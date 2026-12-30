# trace-mentor development CLI

Run `pnpm build` at the workspace root. Invoke locally without installation.

```sh
node apps/cli/dist/index.js help
node apps/cli/dist/index.js version
```

No arguments, help (-h, --help) and version (-v, --version) print to stdout
and exit 0 without opening session data. The version identifies the development
checkpoint only. Run the following from the repository root.

```sh
dir=$(mktemp -d)
mkdir "$dir/input"
cp fixtures/synthetic/v1/{codex,claude}-normal.jsonl "$dir/input/"
node apps/cli/dist/index.js sync --root "$dir/input" --cache "$dir/.trace" --json
node apps/cli/dist/index.js sessions --root "$dir/input" --cache "$dir/.trace" --json
```

Use one dedicated cache per synthetic root with a pre-existing parent.
Both commands require disjoint directories. Unfiltered sessions reads cached metadata
only and checks the source directory exists. Omit --json for human output.
Sync reuses unchanged rows and atomically replaces the snapshot. Equal normalized copies collapse.
Exit 0 includes empty success. Exit 2 means usage error. Exit 3 means partial
input, with code-only warnings on stderr and a count of accepted sessions.
If no input is usable or a filesystem read fails, the old cache remains. Exit 1 means a fatal error
such as conflicting copies or invalid cache. Fix inputs and repeat sync.
No automatic home scan, persistent process, package installation or scoring.
Run `node --test apps/cli/*.test.mjs` after building to repeat the tests.

Both commands reject a snapshot bound to a different canonical input
directory. Use the original root or a separate cache. An explicit sync
can rebuild legacy or corrupt snapshots from the selected input. If the
original source is uncertain, choose a fresh cache to preserve the old one.

## Search and inspect

After sync, try the following with the same disposable examples.

```sh
node apps/cli/dist/index.js sessions --root "$dir/input" --cache "$dir/.trace" --keyword boundary --limit 1 --json
node apps/cli/dist/index.js inspect --root "$dir/input" --cache "$dir/.trace" --provider codex --id codex-normal --revision 1 --json
```

Plain sessions JSON remains an array. Any search option selects paginated
JSON with items, cursor and partial. Use --limit 1 through 100 (default 25)
and repeat all filters with --cursor TOKEN. Restart at page one after sync
or a filter change. --from and --to include both UTC start days (YYYY-MM-DD)
and exclude unknown dates. The SDK also supports dateMode activity for
chart links. --provider accepts codex or claude. --keyword matches IDs
or message text using NFC and lowercase. Search returns metadata only.

Keyword search and activity ranges replay matching candidates from disk.
Inspect checks source and normalized digests before returning private
ordered content for the exact provider, ID and revision. Keep this output
local. It may contain sensitive text and tool results. A stale or missing
selection exits 1. Re-sync before retrying. Use a fresh sync for v2 caches.

## Open an indexed workspace offline

Install the pinned Chromium build during setup. Run the following from
the workspace root with Node 22.24.0 and pnpm 10.28.0.

```sh
pnpm install --frozen-lockfile
pnpm --filter @trace-internal/dashboard exec playwright install chromium
pnpm build
dir=$(mktemp -d)
mkdir "$dir/input"
cp fixtures/synthetic/v1/*-normal.jsonl "$dir/input/"
node apps/cli/dist/index.js sync --root "$dir/input" --cache "$dir/.trace"
node apps/cli/dist/index.js dashboard --root "$dir/input" --cache "$dir/.trace"
```

The command opens Session Explorer in a temporary Chromium profile.
Close its window or stop the command with Ctrl+C. Add `--headless` for
automation. Wait for `Dashboard ready.` before sending SIGTERM.
The launcher needs the built dashboard and the workspace Playwright
installation. No HTTP listener, browser extension or provider credentials
are needed. The static Vite preview remains a separate synthetic demo.

The worker reads only the chosen index snapshot and source root. After
sync, close and reopen the dashboard to load a changed snapshot. An empty
index stays empty. Source changes can make detail unavailable until sync.
Do not pass real sessions without explicit, separate authorization.

### Directory and hour drill-down

Use `stats --facets --json` with the same cache and root to obtain the v3
workspace, its inclusive UTC range and execution coverage. Each directory
lists the latest matching session keys. Output sums measured samples in the
range, including measured zero. A null total means no measured output.
The sparse hour buckets count completed shell executions by UTC hour across
the selected days. An absent bucket cannot establish zero when coverage is
partial or unknown. Local times with explicit offsets normalize to UTC.
Timestamps without an offset remain unknown.

Use `sessions --facets --json` for directory choices, recorded titles or ID
fallbacks, and whole-session shell counts. Add `--directory KEY` (including
`unknown`) or `--hour 0` through `--hour 23` to select a facet. With an hour,
the date range applies to execution time. Without an hour, start dates
remain the default. SDK chart callers use `dateMode: "activity"` for
directory drill-down. Keep the complete filters and revision when paging.
The first supported main working directory identifies a resumed project.
Only the basename and opaque key are returned. Common basenames receive a
short suffix. A key supports grouping and does not provide anonymity.

Search covers IDs, observed main conversation messages, questions, options
and answers. Tool output, hidden wrappers, uncertain actors and goals stay
out of keyword matches. Rich queries reread the pinned local snapshot to
avoid storing text or directory paths in the index. Use a fresh sync after
upgrading the reader.

## Analyze one session

Build first with `pnpm build`. Both commands require the same provider, ID
and positive revision as inspect. This example uses a disposable source
and cache with the four delayed confirmation questions from #175.

```sh
dir=$(mktemp -d)
mkdir "$dir/input"
cp fixtures/synthetic/v3/codex-log.jsonl "$dir/input/"
node apps/cli/dist/index.js sync --root "$dir/input" --cache "$dir/.trace" --json
for command in analyze analyze decisions; do
  node apps/cli/dist/index.js "$command" --root "$dir/input" --cache "$dir/.trace" --provider codex --id harbor --revision 2 --json
done
```

Both commands return the same evidence. Expect a miss followed by two hits.
The JSON `cache` field is the only difference. `decisions` retains proposal,
option, response and action [citations](../../packages/sdk/decisions.md).
The first proposal in this example resolves to "When?" with options "Soon"
and "Later" and the recorded reply "Later". Resolve spans against the
same inspected v3 replay via `resolveExcerpt`. The session key, event, item
and option identify the original evidence. An empty list means no supported
proposal remains after exclusions. Neither command executes tools or sends evidence.

The SDK's `analyzeSession(cache, root, key, options)` can receive explicit
[verification links](../../packages/sdk/verification.md) in a map keyed by
decision ID. The CLI supplies none. Each entry in `verifications` retains
the corresponding proposal and its scoped key. An empty checks list makes
no assertion about nearby shell commands, responses or test outcomes.

Each provider and session ID has one local analysis file. Its provenance
binds the requested key to source and replay digests, extractor version,
correction revision and explicit link digest. Bump the extractor version
when the extraction rules change. The SDK and CLI read the local
correction revision automatically. A new overlay begins at revision zero.
A hit reopens the indexed evidence, checks citations and verification links
and skips decision extraction. Keep this derived data private. Checksums
detect damage and do not authenticate an untrusted cache.

Run sync again when source bytes change. Missing evidence, stale keys or
unsafe paths fail with exit 1. Interrupt the CLI with Ctrl-C or supply
an SDK AbortSignal. Results publish by atomic rename after a final scope
check. Cancellation before publication preserves the previous entry.
After a forced process exit an unused temporary file may remain.

## Correct an extracted rationale

In Decision Review, replace the inferred rationale, exclude a decision or
undo the last change for that decision. An edit never modifies the original
evidence or a completed run. Each edit and undo increments the revision.
Reopen the same workspace and cache to recover the overlay.

Run the commands above again after saving an edit. The first analysis
refreshes, then subsequent reads hit the updated cache. The JSON field
`correctedRationale` holds reviewer text separately from the original
`rationale` citation. Both commands omit excluded decisions and their
verification entries. Only the private review client requests
`includeExcluded: true` so that it can offer undo.

The SDK exposes `readCorrections(cache, root, key)` and
`writeCorrection(cache, root, key, edit)`. Use the returned `scope` and
`revision` as the edit's `scope` and `expectedRevision` alongside
`decisionId`. Use `op` equal to `replace` with nonblank `text` up to 4,000
UTF-16 code units, or `exclude` or `undo` without text. Reload before
retrying a stale edit. The scope binds workspace, cache, session revision,
source and replay digests and extractor version. A changed source gets a
separate overlay even if its session ID and revision remain identical.

The private cache includes correction history, including earlier text
after undo. Removing the cache also removes that history. A process killed
during publication may leave a lock beside the correction file. If this
happens, close all clients for that cache and remove only the abandoned
`corrections-*.json.lock` file before resuming. Never edit the source logs.

## Validate a profile offline

Run these from the workspace root after building.

```sh
node apps/cli/dist/index.js profile --json
node apps/cli/dist/index.js profile --profile fixtures/synthetic/profiles/team.yaml --json
```

The first command uses the bundled profile. The second checks a bilingual
[team profile](../../fixtures/synthetic/profiles/team.yaml) and its Markdown
rubric. Neither command opens a session or calls an evaluator. Exit 1
indicates a profile error and exit 2 indicates invalid arguments.

Use one UTF-8 YAML mapping up to 1 MiB with unique keys and no tags, anchors
or aliases. Set schemaVersion to 1 and quote the version string. Use stable
metric IDs, labels, weights from 0 to 100 with at least one positive weight,
and increasing anchors spanning 0 to 100. Include an insufficient-evidence
example for each metric. Use observed-weight aggregation and exclude missing
scores. Scripts and additional keys are rejected.

Set promptFile to a relative Markdown file such as `prompts/review.md`
under the YAML directory. Use ordinary files without links and forward
slashes without dot segments. The UTF-8 prompt is limited to 128 KiB and
32,768 UTF-16 code units. The SDK treats Markdown as text without rendering
or following links. The CLI prints a summary without the prompt or examples.

The JSON summary includes separate SHA-256 identities for the decoded
prompt and validated configuration. Formatting and prompt filenames do
not affect the configuration hash. Metric order, labels, weights and
examples do. A prompt edit changes the prompt hash independently.

### Evaluate a reviewed session offline

After syncing an isolated synthetic root, select the exact indexed revision.
For example, with the unchanged v1 codex-normal fixture in that root, run

```sh
node apps/cli/dist/index.js evaluate --root "$ROOT" --cache "$CACHE" \
  --provider codex --id codex-normal --revision 1 --evaluator local-rubric-v1 --json
```

The default returns one observed decision axis out of six, with total 50.
Add `--profile fixtures/synthetic/profiles/team.yaml` for a team rubric.
This case has insufficient evidence for both team metrics. JSON includes
the evaluator, configuration and prompt hashes, scores and source coordinates.
Keep results local. Invalid arguments return 2 and rejected evaluations return 1.

Replace `--evaluator local-rubric-v1` with `--eligibility` to inspect the
indexed revision without starting an attempt. SDK `evaluationEligibility`
returns the same version 1 policy. Counts are eligible and total replay
events, with exclusions by reason. Metric weight coverage is separate.

The frozen v2 controls retain their original gate. Synthetic format tests
also cover Codex 0.169.1 semantic user events and aligned user provenance,
and Claude Code 2.1.231 user envelopes in a single resolved parent chain.
Only observed developer evidence surviving corrections and reply matching
can be cited. Tools and assistant messages stay outside the evidence set.
Unknown versions, ambiguous authorship, child agent IDs, gaps, forks and
unfinished records block evaluation. An unavailable root or stale revision
requires checking the source selection and syncing again. These tests do
not certify installed provider versions or authorize access to real data.

The explicitly selected evaluator is a
deterministic local calibration rule. It matches unique rubric examples and
a narrow English direct-choice pattern in the default rubric. It cannot
interpret arbitrary instructions or measure hosted model quality.

SDK callers can pass a trusted local adapter to `prepareEvaluation`. Preparation
can reuse cached analysis and does not invoke the adapter. Explicit `run()`
passes rubric instructions, unweighted metrics and eligible developer
evidence with opaque IDs. It omits source locations, transcript context and
other sessions. Changed inputs, unknown evidence and malformed results fail
closed. Adapter code runs in-process and must be trusted to stay offline.
There is no automatic fallback.

### Preview an opt-in Codex request

Keep external evaluation disabled unless team policy permits a specific
Codex model. The trusted launch environment must supply
`TRACE_CODEX_POLICY=allow`, `TRACE_CODEX_MODEL` (exact Codex model ID, including the Sol catalog IDs gpt-6.2-sol, gpt-6.1-sol, gpt-6-sol and gpt-5.6-sol)
and `TRACE_CODEX_API_KEY` through a private credential manager. Never pass
the key as an argument or include it in fixtures. The adapter uses only
the OpenAI Responses API at `https://api.openai.com/v1/responses` with
storage disabled, no tools, no redirects and a 30-second request timeout.
Provider retention rules still apply. It does not use a local Codex login.

For approved invented data, replace `--evaluator local-rubric-v1` above
with `--evaluator codex --preview` and include the desired team profile.
Review the destination, model, session revision, profile, prompt, metrics
and every excerpt privately. Stop if any content is outside the approved
scope. To approve that single request, repeat the same arguments replacing
`--preview` with `--confirm` and enter the confirmation at the prompt.
It expires after five minutes. A new Codex preview for that session replaces
it. Do not share, log or automate confirmations. Local rubric previews also
show private input but need no external consent.

Progress goes to stderr. Interrupt with Ctrl-C. Failed attempts retain prior
results. A cache hit skips inference. With eligible evidence both fresh
analysis and reused extraction can invoke the model. Use `--force` only to
bypass score reuse. The configured model must match the returned model ID.
Actual availability and latency require separate installed verification.

### Read evaluation history

Repeat the same evaluation to reuse a validated result. Add `--force` to
run the local rubric again while allowing analysis reuse. Read attempts for
the exact revision, newest first, with

```sh
node apps/cli/dist/index.js history --root "$ROOT" --cache "$CACHE" \
  --provider codex --id codex-normal --revision 1 --json
```

The JSON object contains an `attempts` array. Each item has the same format
as the result of `evaluate --json`. A first run on a cold cache reports
`fresh`, an exact repeat reports `cache` and a forced run on warm analysis
reports `reuse`. A failed or cancelled attempt has no scores. Earlier results
remain available. See [attempt storage](../../packages/sdk/attempts.md).

### Evaluate from the dashboard

The dashboard always includes the built-in profile. Optionally launch
`trace-mentor dashboard --root DIR --cache DIR --profile FILE` with a local
team YAML profile. The worker resolves its scoped prompt. Browser requests
specify a profile slot and the confirmed identities, never a file location.

Open a supported session, choose **Skill Map**, select a profile, then use
**Evaluate**. Confirm the session revision, profile version and local evaluator
before running. Opening or translating the view never starts an evaluation.
Matching results may be reused. If a team file changes, refresh the profiles
and review the new selection. A failed or cancelled run leaves the previous
result available. **Apply weights** previews a local change without creating
an attempt or updating saved scores. Only the offline local rubric is available.

### Query growth by activity

After syncing and evaluating local synthetic sessions, read a UTC period with

```sh
node apps/cli/dist/index.js growth --root "$ROOT" --cache "$CACHE" \
  --period week --from 2025-12-29 --to 2026-01-04 --json
```

Use `--period month` for calendar months. Optional `--profile ID` selects a
profile identifier across versions. For the bundled rubric use
`--profile trace-default`. Each version still has its own series. The text
summary prints the period start, unique session count, mean score and
exclusions. JSON adds metric means and the original session and run keys.
The unchanged v1 normal fixtures have no dated activity. Their completed
results appear separately under `undated`. See [growth](../../packages/sdk/growth.md).

### Prepare a private 1on1 draft

After syncing, run the following with the current provider, session ID and
revision. Omit selection arguments for an empty memo template. This works
even if the session has no structured decisions.

```sh
trace-mentor briefing --root "$root" --cache "$cache" --provider codex \
  --id harbor --revision 2 --json
```

For the synthetic `v3/codex-log.jsonl` control, inspect `decisions --json`
with the same root, cache, provider, ID and revision. Take `scope` from
`provenance.correctionScope` and `revision` from
`provenance.correctionRevision`. Supply each chosen ID once, in the order
you want to discuss it.

```sh
trace-mentor briefing --root "$root" --cache "$cache" --provider codex \
  --id harbor --revision 2 --scope "$scope" --correction-revision "$revision" \
  --decision d_line5_2 --decision d_line5_0 --json
```

The result contains two prompts in that order. Changing the source or
correcting a decision requires a fresh selection. An unknown or excluded
ID rejects the entire request. The command never invokes a model, saves
a draft or grants sharing permission. Keep the JSON private because it
contains local session and evidence references.

## Review and save a local file

Build the workspace first. Choose one indexed revision with a decision and
a new output name in an existing directory. The examples use the synthetic
Codex log. The command supports `html`, `markdown`, `mermaid` and `png`.
PNG needs the local Playwright Chromium build.

```sh
node apps/cli/dist/index.js export --root "$root" --cache "$cache" \
  --provider codex --id harbor --revision 2 --format markdown \
  --output discussion.md
```

1. Enter one or more topic numbers in order, separated by commas.
2. Read the full preview. Check the prose for private details that automatic
   masking missed. Mermaid includes topics alone. The other formats include
   the paired questions. To edit a selection, use Export Studio or the JSON
   interface below.
3. Enter the approval text shown for this attempt. An interactive terminal
   asks for `approve`. Piped input or output requires `approve` followed by a
   space and the fresh preview ID. A blank line cancels.

### JSON interaction

Use `--json` for newline-delimited JSON over one running process. Keep this
private protocol local. Do not record the choices, tokens or previews in logs.
Display the exact preview to the user and wait for explicit approval.

| Trace writes one line | Caller replies with one line |
| --- | --- |
| `{"choices":[{"token":"…","topic":"…","question":"…"}]}` | `{"items":[{"token":"…","topic":"Revisit timing"}]}` |
| `{"id":"…","format":"markdown","projection":{"version":1,"items":[…]}}` | `{"approve":"…"}` using the displayed preview ID |
| `{"status":"saved"}` | No reply |

Each selection item requires a current token. Overrides of `topic` or
`question` are optional. Omit question overrides for Mermaid. A changed
selection, format or source requires a new preview. A reply from another
attempt cannot authorize the file.

A successful save exits 0. Invalid arguments exit 2. Cancellation, stale
approval, unsupported output and write failure exit nonzero. Trace stages
the complete file with owner permissions beside the destination and links
it into place exclusively. Existing files are never replaced. Use a local
filesystem with hard-link support. A forced process kill may leave a hidden
staging file. It cannot publish an incomplete final file.
