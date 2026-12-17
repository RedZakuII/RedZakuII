---
description: Inspect live Emacs file buffers or Flymake diagnostics
argument-hint: "[diagnostics BUFFER]"
---
Use only `python3 ~/.pi/agent/workbench/emacs.py buffers` to list local file buffer names, modes, save state, line number and visibility, or replace buffers with diagnostics and supply a single exact buffer name on stdin via a quoted literal heredoc to inspect Flymake. Don't read contents or run arbitrary Lisp. Ask if ambiguous. If server is unavailable explain this, don't start another one.

Request: ${@:-buffers}
