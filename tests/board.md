# Offline check for #64

Run `sh tests/bootstrap-ci.sh` and `node --test tests/board.test.mjs`.
The latter injects a broken local action path in a temporary checkout copy.
The active workspace, security and CodeQL workflows must resolve their local
dependencies. If pj-status returns, it must resolve its manifest too.

Run this optional historical predicate replay from the repo root with
Node 22.24.0. Install the evaluator separately before going offline.

```sh
set -eu
dir=$(mktemp -d)
npm install --prefix "$dir" --ignore-scripts --no-audit --no-fund @actions/expressions@0.3.62 yaml@2.9.1
git show bb9aae0:.github/workflows/pj-status.yml > "$dir/old.yml"
cp tests/board-replay.mjs "$dir/"
env -i PATH="$PATH" node "$dir/board-replay.mjs"
```

The workflow copied in b8a1a4e referenced a missing sync-project-status
manifest in both jobs. Run 52500526399 failed before the action could run.
The eight synthetic cases exercise actual historical job conditions only.
Opening an issue, adding a status label and dispatching issue reconciliation
select the issue job. Only an enabled PR reconciliation dispatch selects
the linked PR job. Other labels, edits, disabled reconciliation and PR events
select neither. No credentials, checkout action, project reads or writes.

Main deleted the workflow in d119382. Keep it removed pending a decision
on retirement or a Trace-specific project and status mapping. No linked
issue resolution or actual board updates have been verified.
