# Contributing to Trace

Choose a ready [roadmap](docs/ROADMAP.md) issue and check its dependencies.
From the repository root, replace N with the issue number.

```sh
git fetch origin
git worktree add -b issue-N .codex/worktree/issue-N origin/main
cd .codex/worktree/issue-N
```

For a stack, use the prerequisite branch as the base and identify it in
the PR. Recheck the diff against main when the prerequisite lands.
Commit a failing regression or acceptance test, implement the smallest
passing change, then clean up. Use short conventional commits. Run the
[workspace checks](README.md) and `sh tests/privacy.sh`. Review
`git diff --cached` and `git ls-files` before pushing. Include `Closes #N`,
reproduction steps, limitations and sanitized results. Wait for passing CI
and reviewer approval on the latest revision.

## Ownership and review

Research A reconstructs Codex records, B studies Claude Code branches and
subagents, and C evaluates evidence, scoring and UI latency. Each track
documents methods, supported inputs, limitations and a reproducible synthetic
case. Review feasibility together before freezing contracts.

Team A owns the SDK, indexing, parsers and CLI. Team B owns the dashboard,
accessibility and QA. For shared changes, propose a schema version, explain
compatibility and migration, update synthetic fixtures and golden outputs,
run producer and consumer tests, and obtain approval from both teams.

## Data boundaries

Use invented examples in fixtures/synthetic after review. Never copy real
transcripts, tokens, machine paths, screenshots or local logs into an issue,
PR, fixture, artifact or CI job. Redacting names alone can leave identifying
content. Recreate failures with invented data and inspect the entire output.

Keep authorized source records read-only outside the checkout. Store local
derived data under .trace/ and credentials outside Git. Check paths with
`git check-ignore -v PATH`. Ignore rules cannot protect tracked files or
forced additions. If sensitive data slips in, stop sharing, notify the
maintainer privately and rotate exposed credentials.

## Page review for every dashboard change

Follow the [page checks](apps/dashboard/qa/page-coverage.md) for new routes,
fallbacks and presentation-only views. Keep the page, scoped styles, named
barrel, behavior tests and typed stories together. Update stories and tests
with behavior changes. Run `sh tests/pages.sh` and compare the running app
with its stories at all six combinations of theme and width. Record the
reviewed commit and any intentional differences. A passing browser check
alone cannot approve a visual change.
