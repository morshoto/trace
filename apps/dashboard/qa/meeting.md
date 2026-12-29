# Synthetic meeting rehearsal

Use the pinned Node and pnpm versions, a frozen install, the workspace build
and local Playwright Chromium. From the repository root run
`sh tests/browser-suite.sh meeting 4`. The two provider walkthroughs, disclosure control and
timing bookkeeping controls run in CI. The latency matrix runs separately.

The frozen [v2 capability check](../../../contracts/v2/eligibility.mjs)
permits fresh local evaluation only on the two exact reviewed controls.
Each walkthrough opens and evaluates its provider's original normal control.
It then opens a distinct decision session and checks that Evaluate is absent
and no score was borrowed. The synthetic Codex log and a synthetic Claude
proposal exercise the same single-session workflow from Decision Review
through private save, revised question, approval, isolated presentation,
revocation, cancelled save and both clients' four files. No real provider
records, meeting software, remote evaluator or external recipient are used.

The test compares approved text and bytes across CLI and GUI, checks
unchanged sources and reopens a disposable offline HTML note with the actual
Markdown text and embedded PNG. Negative controls reject contaminated prose
and an undecodable image. To inspect only the two synthetic presentation
windows and notes, run
`TRACE_MEETING_REVIEW=1 sh tests/browser-suite.sh meeting 4`. Review the four
PNG captures in `apps/dashboard/.trace/meeting-review/` locally. Keep them
out of Git and issue attachments.

## Timing

Use a quiet host, with no overlapping builds or browser suites. For a wiring
check, append `--smoke` to the Node command below. Smoke performs one pair
per format and provider and reports no percentiles.

```sh
mkdir -p .trace
git rev-parse HEAD
node apps/dashboard/qa/meeting-timing.mjs >.trace/meeting-timing.json
```

On a single integrated revision, run 20 serial rounds per provider and
rotate the first of the four formats. Each cell has 20 CLI and 20 GUI saves
with distinct destinations. A fresh gate approval precedes each save.
The same index, three synthetic inputs and one saved topic remain available.
No filesystem cache flush is attempted. The PNG writer starts a new isolated
Chromium instance on each call.

- `cli` starts before spawning a fresh Node process and ends at the saved
  response. It includes automated selection and preview validation.
- `confirm` measures the CLI approval reply through that same response.
- `gui` starts at the warm dashboard's Approve preview click and includes
  automation of the Save file click. `saveMs` starts at that save click.
  Both end two animation frames after the visible saved status. A deterministic
  host picker supplies the local destination. Human reading time, native
  dialog interaction and application launch are excluded.

Report each format, provider and path independently against the provisional
1,000 ms target. Keep all observations, count misses above the target and
report the average of sorted positions 10 and 11 as median and position 19
as nearest-rank p95. Timings include publication. Byte comparison follows
measurement. Mismatches, incomplete trials and invalid samples fail the run.
Record hardware, memory, runtime, bytes and event counts with the results.
A synthetic result gives no live provider, native picker or human usability
certification. The live Claude limitation in #105 remains in effect.
