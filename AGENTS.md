# Working on Trace

Read [CONTRIBUTING.md](CONTRIBUTING.md) and the linked issue before editing.
Start from updated main or the documented prerequisite branch. Use one
`.codex/worktree/issue-N` checkout and one PR per issue. Preserve other work.
Write a failing test first, implement the behavior, then refactor on green.
Use short conventional commits. State the dependency and include `Closes #N`.

Use only synthetic inputs in tests, Git, CI and review evidence. Never inspect
personal provider records without explicit authorization. Keep real data local
and read-only. Stop if a diff or tool output would expose private data.

Route provider and evaluation research to the relevant track owner. Team A
reviews SDK and CLI changes. Team B reviews dashboard and QA changes. Require
both teams to review shared contracts and expected outputs before merging.
