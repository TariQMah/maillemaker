# Maillemaker

For an image-to-inlay request, follow `tools/e41-inlay/SKILL.md`. Generate in this repository with `npm run inlay` and review the editable project in the browser. Both Codex and Claude can run the generator without an open tab.

Use the user's stock first. `data/kit-stock.json` contains approximate original bright aluminum bag counts by exact SWG and ID. Read the current project's palette and stock fields or use MCP `get_inventory` for current entries. Explicit counts, including zero, take precedence. Supplier availability is a separate fact. Never transfer a balance across sizes or between bare aluminum and an anodized finish. Check both finished dimensions against 15 inches unless the user explicitly sets a larger limit.

Before calling a size readable, compare the original and woven preview side by side at the same motif height. Reject sizes where the weave obscures defining gaps or contours, even when the flat chart passes its score threshold.

## Switching between tools

The user moves between Claude, Codex and Antigravity when one gets stuck. If the same problem survives two attempts, stop and say so. Overwrite `local/handoff.md` with the goal, what was tried, what happened, and the next idea to test. When picking up from another tool, read that file and check `git status` first, and don't repeat what already failed.
