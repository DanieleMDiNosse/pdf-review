"""Read only PDFs selected by this plugin's live Desktop panel.

RPC callers supply no paths. The panel redeems its own one-shot request via
Hermes' session-scoped callback. No descriptors or file contents are cached.
"""

import base64
import hashlib
import hmac
import json
import os
import secrets
import stat
import sys
import threading
import time
import unicodedata
from contextlib import contextmanager
from pathlib import Path

BLOCK = 512 * 1024
IDLE_SECONDS = 3600


def _private_dir():
    # Never accept a data directory from the RPC caller. Only look in this
    # plugin's own Desktop data folder, not the host's grants or config files.
    override = os.environ.get("HERMES_DESKTOP_USER_DATA_DIR")
    if override:
        base = Path(override)
    elif sys.platform == "darwin":
        base = Path.home() / "Library" / "Application Support" / "Hermes"
    elif os.name == "nt":
        base = Path(os.environ.get("APPDATA", "")) / "Hermes"
    else:
        base = (
            Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config")
            / "Hermes"
        )
    return base / "plugin-files" / "data" / "pdf-review"


def _sensitive(part):
    name = "".join(
        c
        for c in unicodedata.normalize("NFKC", part).casefold()
        if unicodedata.category(c) not in ("Cf", "Mn", "Me")
    ).rstrip(" .")
    return name in (".ssh", ".gnupg", ".aws", ".kube", ".env") or name.startswith(
        (".env.", "id_rsa.", "id_ecdsa.", "id_dsa.", "id_ed25519.")
    )


def _version(s):
    if not stat.S_ISREG(s.st_mode) or s.st_nlink != 1:
        raise ValueError
    return (s.st_dev, s.st_ino, s.st_size, s.st_mtime_ns, s.st_ctime_ns)


def _selected(data):
    root = Path(data["folder"])
    name = data["path"]
    if (
        not root.is_absolute()
        or root == root.parent
        or not name.lower().endswith(".pdf")
    ):
        raise ValueError
    parts = name.split("/")
    if any(p in ("", ".", "..") or "\\" in p or ":" in p or "\0" in p for p in parts):
        raise ValueError
    path = root.joinpath(*parts)
    if any(_sensitive(p) for p in path.parts[1:]):
        raise ValueError
    return path


def _open(path):
    # Walk from the filesystem root with directory descriptors where supported.
    if os.open in os.supports_dir_fd and hasattr(os, "O_NOFOLLOW"):
        flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
        directory = os.open(path.anchor, flags | os.O_DIRECTORY)
        try:
            for part in path.parts[1:-1]:
                child = os.open(part, flags | os.O_DIRECTORY, dir_fd=directory)
                os.close(directory)
                directory = child
            return os.open(path.name, flags, dir_fd=directory)
        finally:
            os.close(directory)
    return os.open(path, os.O_RDONLY | getattr(os, "O_BINARY", 0))


@contextmanager
def _checked(path, expected=None):
    if path.resolve(strict=True) != path:
        raise ValueError
    version = _version(path.lstat())
    if expected is not None and version != expected:
        raise ValueError
    with os.fdopen(_open(path), "rb", buffering=0) as stream:

        def check():
            if (
                _version(os.fstat(stream.fileno())) != version
                or path.resolve(strict=True) != path
                or _version(path.lstat()) != version
            ):
                raise ValueError

        check()
        yield stream, version
        check()


class Reader:
    def __init__(self, ask):
        self.ask = ask
        self.private = _private_dir()
        self.entries = {}
        self.lock = threading.Lock()

    def _start(self, sid, request):
        if not isinstance(request, str) or not 1 <= len(request) <= 64:
            raise ValueError
        # A session callback alone does not establish that the reply came
        # from our panel. Bind its exact selection to a one-use local proof.
        challenge = secrets.token_hex(32)
        grant = self.ask(
            sid, "authorize", {"request": request, "challenge": challenge}, timeout=8
        )
        if not isinstance(grant, dict) or not self.private.is_absolute():
            raise ValueError
        proof = self.private / f"access-{challenge}.txt"
        try:
            with _checked(proof) as (stream, _):
                value = stream.read(65)
            proof.unlink()
        except OSError:
            return {
                "error": "Cannot verify local Desktop access. Check the Review PDF installation and reload."
            }
        message = json.dumps(
            [sid, request, grant["folder"], grant["path"], grant["size"]],
            ensure_ascii=False,
            separators=(",", ":"),
        )
        if not hmac.compare_digest(
            value, hashlib.sha256(message.encode()).hexdigest().encode("ascii")
        ):
            raise ValueError
        path = _selected(grant)
        with _checked(path) as (stream, version):
            if version[2] != grant["size"] or not stream.read(5) == b"%PDF-":
                raise ValueError
            stream.seek(0)
            digest = hashlib.sha256()
            while chunk := stream.read(BLOCK):
                digest.update(chunk)
        key = secrets.token_hex(32)
        with self.lock:
            if len(self.entries) >= 128:
                self.entries.pop(next(iter(self.entries)))
            self.entries[key] = (sid, path, version, time.monotonic())
        return {"key": key, "sha256": digest.hexdigest(), "size": version[2]}

    def __call__(self, params, *, session_id, **kwargs):
        if not session_id or not isinstance(params, dict):
            return {"error": "Open a live chat first."}
        try:
            op = params["op"]
            if op == "open":
                return self._start(session_id, params["request"])
            key = params["key"]
            with self.lock:
                sid, path, version, last = self.entries[key]
                if time.monotonic() - last >= IDLE_SECONDS:
                    del self.entries[key]
                    raise ValueError
                if sid != session_id:
                    raise ValueError
                if op == "close":
                    del self.entries[key]
                    return {"closed": True}
            begin, end = params["begin"], params["end"]
            if (
                op != "read"
                or type(begin) is not int
                or type(end) is not int
                or not 0 <= begin < end <= version[2]
                or end - begin > BLOCK
            ):
                raise ValueError
            with _checked(path, version) as (stream, _):
                stream.seek(begin)
                data = stream.read(end - begin)
                if len(data) != end - begin:
                    raise ValueError
            with self.lock:
                if key not in self.entries:
                    raise ValueError
                self.entries[key] = (sid, path, version, time.monotonic())
            return {"data": base64.b64encode(data).decode("ascii")}
        except (OSError, KeyError, TypeError, ValueError, RuntimeError, AttributeError):
            return {
                "error": "Cannot verify this PDF. Check access and reload the original file."
            }
