# Maillemaker

For an image-to-inlay request, follow `tools/e41-inlay/SKILL.md`. Generate in this repository with `npm run inlay` and review the editable project in the browser. Both Codex and Claude can run the generator without an open tab.

Use the ring size the user gives, or the one on their current sheet. The app does not track rings on hand. Check both finished dimensions against 15 inches unless the user explicitly sets a larger limit.

Before calling a size readable, compare the original and woven preview side by side at the same motif height. Reject sizes where the weave obscures defining gaps or contours, even when the flat chart passes its score threshold.

## Switching between tools

The user moves between Claude, Codex and Antigravity when one gets stuck. If the same problem survives two attempts, stop and say so. Overwrite `local/handoff.md` with the goal, what was tried, what happened, and the next idea to test. When picking up from another tool, read that file and check `git status` first, and don't repeat what already failed.
