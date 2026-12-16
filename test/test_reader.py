"""Local large-file worker: no live profile, gateway or user files needed."""

import base64
import hashlib
import os
import json
from unittest.mock import patch
import tempfile
import unittest
from pathlib import Path
from agent.pdf_reader import Reader, BLOCK


class TestReader(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.path = self.root / "my paper.pdf"
        self.content = b"%PDF-1.6\n" + os.urandom(BLOCK + 13)
        self.path.write_bytes(self.content)
        self.data = {
            "folder": str(self.root),
            "path": self.path.name,
            "size": len(self.content),
        }
        self.calls = []
        self.private = self.root / "private"
        self.private.mkdir()

        def approve(session, name, payload, **kw):
            request = payload["request"]
            self.calls.append((session, name, request))
            if request != "expected":
                return None
            proof = self.private / ("access-" + payload["challenge"] + ".txt")
            message = json.dumps(
                [
                    session,
                    request,
                    self.data["folder"],
                    self.data["path"],
                    self.data["size"],
                ],
                ensure_ascii=False,
                separators=(",", ":"),
            )
            proof.write_text(
                hashlib.sha256(message.encode()).hexdigest(), encoding="ascii"
            )
            return self.data.copy()

        self.read = Reader(approve)
        self.read.private = self.private

    def start(self):
        return self.read({"op": "open", "request": "expected"}, session_id="A")

    def test_hash_and_reads(self):
        info = self.start()
        self.assertEqual(self.calls, [("A", "authorize", "expected")])
        self.assertEqual(list(self.private.iterdir()), [])
        self.assertEqual(info["sha256"], hashlib.sha256(self.content).hexdigest())
        result = self.read(
            {"op": "read", "key": info["key"], "begin": 7, "end": 31}, session_id="A"
        )
        self.assertEqual(base64.b64decode(result["data"]), self.content[7:31])

    def test_unverified_client_and_changed_grant(self):
        approve = self.read.ask
        self.read.ask = lambda *a, **kw: self.data.copy()
        self.assertIn("error", self.start())
        (self.root / "another.pdf").write_bytes(self.content)
        self.read.ask = lambda *a, **kw: dict(approve(*a, **kw), path="another.pdf")
        self.assertIn("error", self.start())
        self.assertEqual(list(self.private.iterdir()), [])

    def test_expired(self):
        with patch("time.monotonic", return_value=1):
            key = self.start()["key"]
        with patch("time.monotonic", return_value=99999):
            self.assertIn(
                "error",
                self.read(
                    {"op": "read", "key": key, "begin": 0, "end": 5}, session_id="A"
                ),
            )
        self.assertNotIn(key, self.read.entries)

    def test_sensitive_names(self):
        for name in [
            ".env.pdf",
            "id_ecdsa.pdf",
            ".SSH/paper.pdf",
            "i\u200bd_rsa.pdf",
            ".gnupg/sub/report.pdf",
        ]:
            path = self.root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(self.content)
            self.data["path"] = name
            self.assertIn("error", self.start(), name)

    def test_untrusted_callers(self):
        for args in [
            {"op": "open", "path": str(self.path)},
            {"op": "open", "request": "random"},
        ]:
            self.assertIn("error", self.read(args, session_id="A"))
        self.assertIn(
            "error", self.read({"op": "open", "request": "expected"}, session_id=None)
        )
        key = self.start()["key"]
        for session, start, end in [
            ("B", 0, 10),
            ("A", 0, BLOCK + 1),
            ("A", -1, 2),
            ("A", 1, 0),
            ("A", False, 10),
            ("A", BLOCK + 10, BLOCK + 30),
        ]:
            self.assertIn(
                "error",
                self.read(
                    {"op": "read", "key": key, "begin": start, "end": end},
                    session_id=session,
                ),
            )
        self.read({"op": "close", "key": key}, session_id="A")
        self.assertIn(
            "error",
            self.read({"op": "read", "key": key, "begin": 0, "end": 5}, session_id="A"),
        )

    def test_no_links_traversal_or_non_pdf(self):
        (self.root / "other.pdf").symlink_to(self.path)
        (self.root / "bad.pdf").write_bytes(b"not a PDF".ljust(len(self.content)))
        for name in [
            "other.pdf",
            "../my paper.pdf",
            str(self.path),
            "bad.pdf",
            "x.txt",
        ]:
            self.data["path"] = name
            self.assertIn("error", self.start())
        self.data["path"] = self.path.name
        os.link(self.path, self.root / "hard.pdf")
        self.assertIn("error", self.start())

    def test_replacement_same_size_mtime(self):
        key = self.start()["key"]
        replacement = self.root / "new.pdf"
        replacement.write_bytes(self.content)
        stat = self.path.stat()
        os.utime(replacement, ns=(stat.st_atime_ns, stat.st_mtime_ns))
        replacement.replace(self.path)
        self.assertIn(
            "error",
            self.read({"op": "read", "key": key, "begin": 0, "end": 4}, session_id="A"),
        )
