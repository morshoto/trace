# Try Trace offline

This walkthrough uses the trace-mentor 0.1.0 candidate archive and invented
records. No registry release, account or provider login is required. Work in
a new, empty directory outside any checkout. Use a POSIX shell, Node.js
22.24.0, npm and a trusted desktop browser. This version needs its own
independently verified digest. The earlier v0.0.10 freeze does not apply.

## Check the archive and install locally

Obtain the archive privately from the build owner. Put it in the empty
directory. Compare the complete SHA-256 printed below with the independent
build owner’s freeze record for the intended
commit. Stop if the record is missing or the digest differs.

```sh
node --version
npm --version
node -e 'console.log(require("node:crypto").createHash("sha256").update(require("node:fs").readFileSync("trace-mentor-0.1.0.tgz")).digest("hex"))'
```

After verification, stay in this directory and shell for all steps.

```sh
umask 077
unset NODE_PATH
npm install --offline --ignore-scripts --no-audit --no-fund ./trace-mentor-0.1.0.tgz
trace() { ./node_modules/.bin/trace-mentor "$@"; }
trace --version
trace help
node node_modules/trace-mentor/node_modules/playwright/cli.js --version
```

Expect trace-mentor 0.1.0 and Playwright 1.64.1. The archive includes
Playwright but omits its Chromium binary. Only PNG export and headless
automation need it. If you intend to use either feature, arrange
separate provisioning before offline use. The optional command below
downloads browser files and needs network access. Skip it on a provisioned
machine. Never run a download as part of the offline audit.

```sh
node node_modules/trace-mentor/node_modules/playwright/cli.js install chromium
```

## Create two disposable sessions and one rubric

<!-- exercise:start -->
```sh
mkdir input
cat > input/codex-garden.jsonl <<'DATA'
{"type":"session_meta","payload":{"id":"garden-a","revision":1,"cli_version":"0.169.1"}}
{"type":"event_msg","timestamp":"2026-02-02T09:00:00Z","payload":{"type":"agent_message","message":"Consider testing the backup."}}
{"type":"event_msg","timestamp":"2026-02-02T09:01:00Z","payload":{"type":"user_message","message":"I tested the backup before replacing the file."}}
DATA
cat > input/claude-garden.jsonl <<'DATA'
{"sessionId":"garden-b","version":"2.1.231","uuid":"b1","parentUuid":null,"type":"user","timestamp":"2026-02-03T09:00:00Z","message":{"role":"user","content":"SENTINEL_B"}}
DATA
printf '%s\n' 'Credit only explicit developer checks.' > garden.md
cat > garden.yaml <<'PROFILE'
schemaVersion: 1
id: garden
version: "1.0"
label: Garden safety
aggregation: observed-weight
missing: exclude
promptFile: garden.md
metrics:
  - id: safety
    label: Backup check
    weight: 100
    scale: { min: 0, max: 100 }
    anchors:
      - score: 0
        criterion: Explicitly skipped a check
        example: I skipped the backup check.
      - score: 100
        criterion: Checked before replacing
        example: I tested the backup before replacing the file.
    insufficient: An assistant proposed a check.
PROFILE
```

## Inspect before evaluating

Keep the input directory read-only during use. Each root needs its own
separate, private cache. Trace reads the explicitly chosen source. Never
point this exercise at a home directory or a personal session store.

```sh
workspace() { trace "$1" --root "$PWD/input" --cache "$PWD/.trace" --json; }
selected() {
  command_name="$1"
  shift
  trace "$command_name" --root "$PWD/input" --cache "$PWD/.trace" \
    --provider codex --id garden-a --revision 1 --json "$@"
}
workspace sync
workspace sessions
selected inspect
trace profile --profile garden.yaml --json
selected evaluate --eligibility
selected evaluate --profile garden.yaml --evaluator local-rubric-v1 --preview
```

Expect two sessions and no warnings. Check garden-a revision 1 and the
Garden safety profile. Only one of two events qualifies. Inspect the private
preview for the developer action, prompt and metric. Stop if the assistant
proposal or garden-b marker appears in the evidence. Preview creates no run.

```sh
selected evaluate --profile garden.yaml --evaluator local-rubric-v1
selected history
```
<!-- exercise:end -->

Expect one completed attempt scoring 100 because the text matches the
example exactly. The offline rubric checks unique literal examples and a
narrow English choice pattern in the default profile. It cannot interpret
arbitrary team instructions or prove a check happened. Missing evidence
has no score. A matching cached result can skip recalculation. Reweighting
redraws locally. A changed prompt can reuse extracted evidence and still
require a new evaluation.

## Open the private dashboard

```sh
trace dashboard --root "$PWD/input" --cache "$PWD/.trace" --profile garden.yaml
```

Wait for `Dashboard ready.` The default browser opens a private launch link.
Keep this link secret. Add `--no-open` to open it manually or `--port 5173`
to choose the loopback port. A new tab without the full link cannot connect.
Open garden-a in Explorer. Compare the assistant
proposal with the developer statement. In Skill Map, follow the scored axis
back to its evidence, return and select Team. The selected profile controls the next run.
**Applied** identifies the saved result currently shown. Choose Evaluate,
review the exact local input, then cancel.
History should remain unchanged. Run only after reviewing a new preview.
In Growth, check that rerunning the same revision adds no second observation
to the same group. Stop the command with Ctrl+C before syncing again.

For a different source, stop the dashboard and use `trace sync --root DIR
--cache OTHER_DIR`, then `trace dashboard --root DIR --cache OTHER_DIR`.
Use the same absolute paths for both commands. Select only an authorized
directory containing session logs, for example a dated subdirectory of
the Codex sessions folder. Native dated rollout filenames work in place.
Keep the private cache outside the source and any repository. Run sync
again after changes. Omit `--profile` to use the built-in local rubric.

The exercise covers synthetic Codex 0.169.1 and Claude Code 2.1.231.
Claude Code is experimental. Unknown versions, ambiguous attribution, unresolved
branches and gaps can leave a session view-only. Inspect it without
scoring. Correct the source selection or resync after a source change,
then reopen the dashboard. Never rewrite a record to force eligibility.
Partial sync exits 3. Check warnings and resolve missing input before
proceeding. For a root mismatch choose a fresh cache. For an unavailable
dashboard check Node, the port and the selected index. Reopen the latest private link.

## Keep evaluation and sharing separate

Inspection output, previews, histories, corrections, drafts and caches can
contain private text. Keep them local. This package runs only the local rubric. No AI service,
provider credentials or Codex CLI are required or available for evaluation.
The browser connects to 127.0.0.1. Keep the private link out of screen
shares and logs. Stopping the command ends access.

Evaluation never approves sharing. Review each selected field and file
separately in Export Studio. Keep the private dashboard and personal notes
off screen. Share only an approved isolated presentation after obtaining
participant consent. Changes require another approval. Revoking approval
cannot recall files or copies already made.

In a trusted desktop browser with a native file picker, select HTML,
Markdown, Mermaid or PNG. Review the preview and approve the selected
fields. Choose **Save file** and select a new destination. Cancelling the
picker leaves the export unsaved. Trace refuses to overwrite nonempty
files through the picker. Without a picker the browser starts a download,
so confirm the file reached its destination. Inspect it before sharing.
Browser preferences and exports can remain after cache removal.

## Remove the exercise

Close every client first. Verify that the current directory contains only
this disposable exercise. Removing its cache loses the index, history,
approvals, corrections, private drafts and preferences. To rebuild the
index before uninstalling, run `workspace sync` after cache removal.
Original inputs, previously saved exports and browser installations have
independent lifetimes.

```sh
test -f input/codex-garden.jsonl && test -f input/claude-garden.jsonl && rm -rf ./.trace
npm uninstall --offline --ignore-scripts --no-audit --no-fund trace-mentor
test ! -e node_modules/.bin/trace-mentor
test -f input/codex-garden.jsonl && test -f input/claude-garden.jsonl
```

Keep the owner’s original archive intact. Remove only your disposable
directory and any separately saved synthetic exports when finished.
Do not remove shared browser binaries or provider records.
