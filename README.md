# Review PDF for Hermes Desktop

Review scientific documents alongside a local Hermes chat. Select text or draw a box on a figure, collect numbered comments and ask the agent to revise the LaTeX source. The PDF itself stays unmarked.

**Version 1.5.0** · [Release](https://github.com/DanieleMDiNosse/pdf-review/releases/tag/v1.5.0) · [Apache 2.0](LICENSE) · [Privacy and security](SECURITY.md)

## Install in Hermes Desktop

1. Open **Capabilities → Plugins → Install from Git**.
2. Enter `DanieleMDiNosse/pdf-review`, review the **Desktop** viewer and enable it.
3. **For files above 16 MiB**, repeat **Install from Git** with `DanieleMDiNosse/pdf-review/agent`. Review and enable the **Agent** reader in the local profile you use for the chat. The two components are separate so the agent installs only Python code, not a second copy of PDF.js. If using the command line in that profile, run `hermes plugins install DanieleMDiNosse/pdf-review/agent --enable`. Restart the local gateway when idle if prompted.
4. Open an existing local chat. Use **Ctrl+K → Review PDF** or the attachments menu. For PDFs up to 16 MiB you can install **Desktop** alone. Neither option needs a separate build or an API key for the viewer.

For the viewer alone, you can also open `hermes://plugin/install?repo=DanieleMDiNosse/pdf-review&enable=1` in a browser with the Hermes protocol handler installed. The app asks for confirmation. Git installation tracks the repository's default branch at installation time. For a fixed version, use the [release](https://github.com/DanieleMDiNosse/pdf-review/releases/tag/v1.5.0) and the manual instructions below.

This is an independent plugin, **not** an official Marketplace listing. The catalog check flags three dynamic imports in bundled PDF.js. No Hermes core patch or default viewer override is used.

## Get release notifications

Sign in to GitHub and open the [Review PDF repository](https://github.com/DanieleMDiNosse/pdf-review). Select **Watch → Custom**, check only **Releases**, then click **Apply**. If you already watch the repository, open **Unwatch → Custom** to change your preferences.

GitHub will notify you when a new release is published. Choose where to receive alerts in your [notification settings](https://github.com/settings/notifications). Updates are not installed automatically. You can also [check the latest release](https://github.com/DanieleMDiNosse/pdf-review/releases/latest) without signing in.

## Open a PDF from chat

Ask the assistant to put this directive on a line of its own **outside a code block**, replacing the example with the absolute path of your PDF:

```text
::reviewpdf{path="/projects/my paper/paper.pdf"}
```

The card shows the full path and a **Review PDF** button. Nothing opens until you click. Focus the originating chat and choose the containing project folder if prompted. Existing permissions are reused. The button will not discard an active comment draft. Only local absolute PDF paths are supported; use forward slashes on Windows. Use the manual picker for unsupported names or older hosts. Sending a review with a linked source asks the agent to return this button after a verified rebuild. The agent may omit it; the open panel still watches the file. Ordinary file links and the file explorer still use Hermes's native preview.

<p><img width="43%" src="docs/screenshots/panel.png" alt="Area annotation and two review comments"> <img width="43%" src="docs/screenshots/indice.png" alt="Clickable chapter and section outline"></p>

## Getting started

1. In an existing local chat, press **Ctrl+K**, search for **Review PDF**, and press Enter. Alternatively, select **Review PDF** from the chat attachment menu. Widen the panel by dragging its edge.
2. Select **Choose folder**. Grant access to your project folder, not your whole home directory. Open the compiled PDF. To try the plugin, copy `demo/` into a documents folder and open `paper.pdf` or `indice.pdf`. The example documents and sample comments are in Italian to test preservation of non-English content.
3. Check the **TeX** button. A matching `.tex` file is selected automatically when available. Choose the main file to compile if different, including one in a different authorized folder. Select **Review only** to request suggestions without edits. When no source is linked, editing is not requested.
4. In **Text** mode, drag across words on one page. In **Area** mode, draw a rectangle over a diagram, equation or scanned page. Write your comment, then click **Save** or press Ctrl+Enter. Escape cancels. Click a numbered pin or **Edit** to revise it. **Delete → Confirm** removes a comment without renumbering the rest. The page number in the comment list takes you back to that selection.
5. **Send to chat** submits all comments for the current PDF version in one message, including selections on other pages. Check the profile and wait for the local chat to be idle. This sends the request immediately, not as a draft. If a LaTeX source is linked, the request asks the agent to edit the relevant files and recompile them. Hermes approval policies still apply. Check the message in the chat: composer acceptance is not a guarantee of inference or completion. Edit and save a comment to re-enable sending if necessary.
6. Leave the panel open. When a new PDF is written to the same path, it reloads automatically. **Previous comments** shows a read-only list if a revision was archived while the panel was open. Old coordinates are not applied to the new document. With unsent comments, click **Reload** to switch versions. Reopening the exact same document in the same chat restores saved comments. Keep your own project backups; the plugin does not archive PDF files.

## Large documents

Use the same **Review PDF** button and authorize only the folder containing the PDF. For files up to and including 16 MiB, the standard Desktop reader works by itself. Above that boundary, enable both components in a local chat. An older host without plugin request support, a remote-only agent, or a missing local reader cannot serve large files. A separate web server and extra Python packages are not required.

The local reader computes the full SHA-256 digest in blocks when opening the file and before submitting a review. PDF.js then requests ranges as needed, in calls of at most 512 KiB. This reduces data transferred into the viewer; **it does not avoid the full disk scan** or guarantee constant memory use. PDF.js may reserve memory proportional to file length, and large images can need additional memory. The test suite includes illustrated files up to 500 MiB; that is a test size, not a new cap or a performance guarantee.

If a read fails or the reader has been idle for an hour, use **Reload**. Saved comments are restored for the same document. If the file changed while you have unsent comments, reload deliberately and consult **Previous comments**. Use regular, unlocked local PDFs, not symbolic links or hard links.

## Navigation

Use the mouse wheel, trackpad or vertical scrollbar to scroll continuously. The page field follows the viewport. Use the arrows or type a page number and press Enter to jump. Click the zoom percentage to fit the width. Only visible and nearby pages are rendered.

**Outline** opens the hierarchy of bookmarks, if present. In **Text** mode click a link in the printed table of contents or an internal reference to a section, figure, equation or citation. Drag to select text instead. In **Area** mode, page links are disabled. **← Back** returns to the previous position. Internal links support Tab and Enter. External URLs and embedded actions are not executed.

The plugin reads existing PDF destinations; it does not guess them from plain text. For LaTeX, try `\usepackage[hidelinks,linktoc=all]{hyperref}` or `\hypersetup{linktoc=all}` if hyperref is already loaded. Compile until the table of contents and references are resolved. See `demo/indice.tex` and `demo/indice.pdf`.

## Scope and privacy

- This is a Desktop plugin with an optional local agent component. It uses React and the published Desktop plugin interfaces. It does not modify Hermes core, start a server or fetch PDF.js remotely. PDF.js 6.5.438 and its worker are bundled; see `desktop/PDFJS-LICENSE` (Apache 2.0). The plugin is a panel, not a system application. Hermes Desktop currently renders ordinary PDF previews itself; there is no public plugin setting to replace that viewer. Changing the system PDF association will not change the in-app preview.
- Browser Annotate uses browser-window coordinates. Review PDF instead maps the PDF.js text layer and canvas to native PDF coordinates. PNG crops are rendered from the reviewed page, not captured from the desktop.
- Comments are stored outside the PDF in local Desktop storage, keyed by connection, profile, session, path and SHA-256 hash. Storage is not an encrypted archive. Uninstalling the plugin does not guarantee deletion of comments or attachments. At submission, `file.attach` saves PNG crops in Hermes and `host.composer.submit` sends text and local file paths, not embedded thumbnails. The agent can inspect the files with `vision_analyze`. Text, paths and images may then be disclosed to your model provider. Use trusted projects and local chats only.
- The English request preserves the original selected text, filenames and comments. Each annotation contains `id`, `page` (one-based), `text`, `comment`, `rotation`, `viewBox`, `boxes` (normalized coordinates from the top left of the visible page), `pdf` (native PDF coordinates) and `screenshot`. Regions do not perform optical character recognition. Check SyncTeX hints against the actual source and figures. The agent is asked to verify the hash and build without shell escape before replacing the output.
- Password-protected documents are not supported. Check selections in documents with unusual text encoding and use **Area** if needed.

## Installation and maintenance

The Desktop copy lives in `~/.hermes/desktop-plugins/pdf-review/` and is shared by the app. The stable internal ID `pdf-review` preserves previous grants and saved comments. To install manually, copy the contents of `desktop/` (including both licenses) to that folder. Back up any existing customization. For large documents, also copy the contents of `agent/` into `plugins/pdf-review/` in the selected local profile's Hermes home. Enable `pdf-review` for that profile in the plugin manager. Refresh Desktop plugins and, if requested, restart the local gateway when idle. Do not mix an old Desktop bundle with a newer reader. On upgrade from a standalone install, check both switches and the app copy; a manually installed bundle may not be overwritten. Disable/remove the agent and Desktop components separately to uninstall. Changes to the host plugin contract or Desktop storage layout may require a future update.

Sources: `agent/pdf_reader.py` and `agent/__init__.py` (local agent reader), `ranges.mjs` (one-use authorization and byte ranges), `plugin.jsx` (session, files, comments and refresh), `chat.mjs` (card validation and routing), `page.jsx` (rendering, navigation and selection), `links.mjs`, `links.css` (internal links), `review.mjs` (coordinates and request), `style.css`, `build.mjs`. Build with a recent Node.js 22 and Python 3 for the tests: `npm ci --ignore-scripts`, `npm test`, `npm run build`. The build updates `desktop/` and copies the manifest and license to `agent/`; it does not install either component.

Linux integration test: `HERMES_DESKTOP_PYTHON=/path/to/python npm run desktop`. Use a Python runtime with Hermes dependencies including aiohttp, a compiled Desktop checkout with test dependencies in `DESKTOP_ROOT` (default `~/.hermes/hermes-agent/apps/desktop`), Xvfb, xauth, pdfLaTeX and a writable `TMPDIR`. Run `REVIEW_LARGE=20 REVIEW_MATRIX=1 npm run desktop` for the large-file review, visible raster tests, interrupted-read recovery and version checks. The default run checks the standalone viewer and the missing-reader message. `REVIEW_PLUGIN_DIR` and `REVIEW_AGENT_DIR` optionally select the two installed copies to test. The test uses an isolated window and home, the real gateway and the Hermes test inference provider. By default the test applies two deterministic edits. With `MANUAL_REVIEW=1`, it pauses after saving the received message so an agent can inspect `received.txt`, edit the temporary project and compile it. The temporary project is cleaned up afterwards. Set `REVIEW_OUT` to save evidence. Test evidence contains absolute paths. Keep it private. See [Contributing](CONTRIBUTING.md).

## License

Review PDF is licensed under Apache-2.0. Bundled Mozilla PDF.js is distributed under its [Apache-2.0 license](desktop/PDFJS-LICENSE). No affiliation with Nous Research.

## Source references

- [Desktop plugin contract](https://github.com/NousResearch/hermes-agent/blob/7bd5e4f251442d0d9040c06a2e5e65f822672c46/apps/docs/content/en/developer-guide/desktop-plugin-sdk.md)
- [Built-in PDF preview](https://github.com/NousResearch/hermes-agent/blob/7bd5e4f251442d0d9040c06a2e5e65f822672c46/apps/desktop/src/app/chat/right-rail/preview-file.tsx#L1335-L1346)
- [Browser Annotate](https://github.com/NousResearch/hermes-agent/blob/d569a99e186763c0fd318250a5d73068d910e828/apps/desktop/src/app/chat/right-rail/preview-annotate-host.ts) · [File grants](https://github.com/NousResearch/hermes-agent/blob/d569a99e186763c0fd318250a5d73068d910e828/apps/desktop/electron/plugin-files-ops.ts) · [Composer](https://github.com/NousResearch/hermes-agent/blob/d569a99e186763c0fd318250a5d73068d910e828/apps/desktop/src/sdk/composer.ts)
- Tested on the local Desktop build `0d1146454c1f`. Upstream changes were inspected without replacing the installed build.
