# Changelog

## 1.5.0 — local large-document support

- Review PDFs above the Desktop 16 MiB whole-file limit with PDF.js byte ranges. Install the Desktop viewer from the repository root and the optional `agent/` reader in the current local profile. No core modification or external server.
- Keep standalone viewing for smaller documents and explain how to enable large-file support when the reader is missing.
- Verify the full document digest, bind one-use access to the active chat and keep comments separate across recompilations. Block submission after an interrupted read and allow recovery with Reload.
- Exercise the review workflow and illustrated documents up to 500 MiB in isolated Desktop tests.

## 1.4.0 — first public release

- Open an assistant-provided PDF from a Review PDF button in the current local chat. Reuse an existing panel and authorized project folder. Never open a file automatically from a message.
- Ask the assistant to include the button after a verified LaTeX rebuild. Keep the existing file watcher and manual picker independent of the assistant response.
- Package a standalone Desktop plugin for Install from Git, including PDF.js and its worker. No changes to Hermes core.
- Include reproducible build instructions, example projects and tests. The native Hermes PDF viewer remains unchanged. This is not a catalog release.

## 1.3.0 — local release

English interface, continuous vertical scrolling, document outline and internal links, numbered text and area comments, screenshot handoff, LaTeX pairing and reload.
