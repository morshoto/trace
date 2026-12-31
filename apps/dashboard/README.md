# Private dashboard

From the repository root with Node 22.24.0 and pnpm 10.28.0, run
`pnpm install --frozen-lockfile` once with registry access. Then disconnect.

Run `pnpm dev` from the root or `pnpm run dev` here. The script builds the
SDK, worker and presentation, indexes disposable synthetic records, and opens
Explorer in your default browser. Try **harbor** for a decision and export.
Use the full private launch link, including its fragment. A bare URL in a new
tab has no access. Reload retains access in the current tab. Opening another
connection retires prior approvals. Keep the terminal open. Ctrl+C shuts down
the server and removes its temporary workspace. Restart for worker changes.

- `pnpm dev -- --no-open --port 0` prints a private link on an available port.
  The default is 5173 on 127.0.0.1.
- `pnpm dev -- --root DIR --cache OTHER_DIR --profile FILE` indexes an explicitly
  authorized source using a separate persistent cache. The profile is optional.
  Keep all private files outside the repository. Development disables Codex.
- `pnpm dev:demo` and `pnpm preview` (after build, from this directory) are
  standalone sample views. `pnpm storybook` opens the component catalog.
- Run `pnpm build` at the root for production assets. With Playwright Chromium
  provisioned, run `sh tests/browser-suite.sh browser-local 12` at the root.
  For cross-engine QA install Playwright Firefox and WebKit too and run
  `TRACE_MATRIX=all node --test apps/dashboard/qa/browser-parity.mjs`.

Use a trusted browser profile. Extensions, browser sync and saved downloads
are outside Trace's control. Do not forward the port or copy the private
link to chat, screenshots or shared logs. If a connection fails, restart the
command and open its new link. Never reuse an earlier link after restart.

## Shell visual checks

On macOS arm64 with the pinned workspace tools, run from the root

```sh
pnpm --filter @trace-internal/dashboard exec playwright install chromium
pnpm build
pnpm --filter @trace-internal/dashboard smoke
pnpm --filter @trace-internal/dashboard smoke
```

Install the browser before disconnecting. Chromium headless shell
156.0.8078.4, en-US, UTC, 1x, 360×840 and 1280×840, reduced motion,
bundled Inter Latin, system light and dark. Each test starts a temporary
loopback preview and blocks other origins. Shell comparisons cover the
header so changes to the sample content can be reviewed separately.
Native controls can differ on other platforms.

For a negative control in a disposable build, append
`.mast {padding-top: 6px}` to the built CSS and repeat smoke. Expect
visual differences. Rebuild to discard. Never update baselines on failure.
For intentional changes only, TRACE_CANDIDATES=1 writes PNGs to a new
temporary directory instead of comparing. Inspect each candidate before
copying a reviewed change to qa/baselines. Candidate runs are not passes.

## Private sample matrix

Run `pnpm --filter @trace-internal/dashboard matrix` after the build.
The normal offline build supplies the 22 cases at both widths and themes.
Compare the actual headings, definitions and ordered events with the
normalized fixture files, check keyboard activation and focus, and
inspect the eight overview and session images. The chart is a separate
invented two-week example. Test scenario is a local fixture selector.
Sample consent describes synthetic state only. There is no sharing action.

The last test uses a separate dist/qa build that can hold a response
until the next selection. Check the loading state, then release the old
approval after revocation and compare the panel pixels and consent.
The regular build omits this test hook. All previews are temporary.

## Joint synthetic checkpoint

Record the clean integrated SHA with `git rev-parse HEAD`. Use the same
checkout for the frozen install, build, smoke, matrix and these checks.

```sh
node --test tests/replay/*.test.mjs
pnpm --filter @trace-internal/dashboard integration
```

The integration suite reads visible browser metadata for unevaluated,
unknown_date and view_only on both providers. For each capture it runs
the [CLI and SDK replay](../../tests/replay/README.md) twice, requiring a
match and then a rejection after changing only the first speaker in a
temporary copy. No message text is captured. A failure blocks integration.
Repeat on merged main before recording a decision in #74.

## Browser CI

The browser workflow runs on pull requests and main pushes. It uses
Ubuntu 24.04 x64, Node 22.24.0, pnpm 10.28.0, Playwright 1.64.1,
Chromium 156.0.8078.4 and bundled Inter Variable 6.0.1. The harness
sets en-US, UTC and device scale 1. Only loopback asset requests are
permitted during tests.

Linux x64 compares the four synthetic headers with
[Ubuntu references](qa/baselines/ubuntu-24.04-x64) from the
[diagnostic run](https://github.com/morshoto/trace/actions/runs/52522788574).
The text rasterization differs from macOS. Both sets use byte equality.
The original macOS arm64 headers and eight matrix images remain unchanged.
Run the full matrix on macOS arm64 for #74.

After the frozen install, run from the repository root on Ubuntu 24.04 x64.

```sh
pnpm --filter @trace-internal/dashboard exec playwright install --with-deps chromium
pnpm build
sh tests/browser-ci.sh
sh tests/browser-suite.sh smoke 4
sh tests/browser-suite.sh integration 6
```

The wrapper discards raw test output and reports failing case numbers.
Reproduce with the direct package command locally. A failed assertion,
missing summary or skip blocks the job. Candidate capture is disabled in
the wrapper. The job retains only mismatched synthetic header PNGs for
one day for manual review. Never overwrite references automatically.

## Session Explorer

Open **Session Explorer** below the Overview chart. The offline double uses
the 14 synthetic chart sessions and searches their IDs. Select a provider,
keyword and inclusive UTC start dates. Dates outside the range and unknown
start dates are excluded when filtering by date. Tab through the results
and press Enter to select a revision. Page changes focus the first result.

The additive SDK search port returns up to 25 session summaries per dashboard
request. It accepts opaque cursors, reports partial results separately from
failures and uses the v2 Result envelope. A stale cursor requires starting
again. The browser keeps search terms and selection in memory. The frozen
v2 sample client and its fixture selectors stay separate.

Run `sh tests/browser-suite.sh explorer 5` after the regular build.
The QA bundle alone accepts a synthetic search probe for exercising 1,000
rows, delayed responses, partial reads, failures and stale cursors.

### Directory filters and previews

In a synced workspace, select a directory alongside the existing search,
provider and UTC dates. Duplicate names have a short suffix. Unknown
metadata stays filterable. Clear the directory or incoming UTC execution
hour independently using its remove button. Search waits for composed
input to be committed. Filters apply before each 25-row page.

Hover or focus a row to preview its revision. Use **Preview** on touch
screens or press Right Arrow to reach **Open session**. Left Arrow or
Escape returns to the selected row. Activating a row opens it directly.
Escape from detail restores the opening control, page and scroll position.

The preview uses the recorded label, a marked derived label or the session
ID. Execution counts cover the revision. An unknown count differs from a
measured zero. Only an observed main-actor prompt, question or reply can
appear as an excerpt. Stale or foreign responses cannot populate another
row. Search keywords can match more records than these preview excerpts.

After building, run `sh tests/browser-suite.sh facet-preview 3` for the
offline keyboard, touch and duplicate-directory cases. The indexed page
review adds the real directory preview and the incoming-hour and unavailable
Storybook cases. See the language section below for the capture commands.

## Session timeline

Open a result to inspect its revision. Use **Event number** and Enter to
jump by position. Arrow keys move one event, Home and End reach the bounds.
Read the selected event in full below the scrolling previews. Follow parent,
child, sibling and tool links when available. Escape or **Back to sessions**
restores the selected row, page and scroll position.

The SDK supplies the ordered session and corresponding activity. The browser
checks provider, ID, revision and event order before rendering. Pair tool
calls and results by agent and call ID within the selected revision. Keep
unknown dates, speakers and gaps visible. The single session stays in memory
while open. Only 14 previews plus the selected preview can be mounted.

After building, run `sh tests/browser-suite.sh timeline 3`. The QA bundle
exercises a synthetic 10,000-event history at both widths and rejects a
foreign revision. The offline preview uses invented conversations with the
same event counts and dates as the Overview examples.

## Compare pages with Storybook

Run `pnpm build` and `pnpm --filter @trace-internal/dashboard build-storybook`
at the repository root. From `apps/dashboard`, run `node qa/page-review.mjs`.
This opens both static builds on loopback, blocks outside requests and checks
page geometry, fonts, keyboard focus and Japanese examples. It saves the
screenshots and a route-to-story manifest under a fresh ignored
`.trace/page-review/<commit>-*/` directory. Compare each app and story pair
in light and dark at 360, 1280 and 2326 CSS pixels. Inspect the chart labels,
spacing, contrast, long identifiers and timeline. A matching image does
not replace visual review. The command never updates baselines.

## Dashboard language

Choose **Language** or **言語** at the bottom of a page. Keyboard users
can tab once from Theme and activate the language shortcut. The choice
takes effect immediately and stays local. A supported saved choice wins,
then the first supported browser language (including regional variants),
then English. The bundled English and Japanese catalogs work offline.
Storybook has an independent locale toolbar and Japanese stories.

The preview stores only the locale code under `trace.locale`. The offline
launcher also remembers that code for the next launch in the active
cache's `locale` file. Its main-frame binding accepts only `en` and `ja`.
It creates a private file through atomic replacement and ignores linked
or unavailable storage. The browser profile remains disposable. No worker
operation, source file, session key or evidence record changes.

Keep product language separate from the language of evidence. Localize
labels, counts and UTC day labels. Keep provider text, model and command
names, choices, notes, event IDs and precise evidence stamps as recorded.
Native date inputs use browser conventions. Filters retain ISO dates.

### Add a locale

1. Use `src/en.ts` as the canonical shape. Add a bundled catalog like
   `src/ja.ts` with every message, status code and count formatter.
   Use `useLocale()` in components and dialogs. Keep machine keys stable.
2. Register the supported code in `src/locale.tsx`, the launcher setting
   validator and Storybook toolbar. Use the English catalog as fallback.
   Expose the choice only when its catalog is ready.
3. Extend parity, fallback and language-variant tests. Exercise switches
   with a pending input and mixed-language evidence. After `pnpm build`,
   run `sh tests/browser-suite.sh locale 4`, `sh tests/pages.sh` and
   `sh tests/pages.sh --japanese`. From this directory run both
   `node qa/page-review.mjs --indexed` and `node qa/replay-review.mjs`
   with and without `--japanese`. Inspect each app and Storybook pair in
   both themes at all three widths. These commands never approve images.

### Hourly activity and output by directory

Open Overview in the local dashboard. Its date and provider filters apply to the
daily chart, hourly shell executions, output tokens and recent sessions. Hours
combine the same UTC hour across the selected dates. Only hours with recorded
executions have bars. Select a bar to open matching sessions or expand Directory
breakdown to read the exact counts. Directory buttons open the same range in
Explorer. Zero means measured zero, Unknown means no observation, and Partial
marks an incomplete total. Output tokens and overall token usage are distinct
measures. Recent entries retain SDK order and open their exact revision.

Run `sh tests/browser-suite.sh directory-activity 4` from the repository root
after building. The synthetic worker checks midnight and 23:00 UTC, matching
directory colors, named values and keyboard drill-down at 360, 1280 and 2326
CSS pixels. Compare the local #overview with Pages/Overview/DirectoryActivity,
ManyDirectories and Indexed in both themes and locales via the indexed page
review commands above. Review candidates manually. No baseline is updated.

## Decision Review

Open a session from the local workspace, then choose **Decision Review**.
The secondary action opens a separate in-memory view for that exact
provider, ID and revision. The browser address stays unchanged. Escape or
**Back to session** returns to the same conversation, retaining its selected
event, scroll position and invoking button. A session with no supported
proposals has an empty state. Unavailable or mismatched evidence fails closed.

The numbered list distinguishes repeated questions. Each detail shows the
assistant's proposal and options, verbatim developer responses, inferred
outcome and any linked verification evidence separately. A recorded choice
does not by itself establish an action. Ambiguous answers never mark an
option selected. No recorded result means no observed verification. The
worker runs the scoped SDK analysis locally and resolves citations against
the pinned replay. Only display evidence crosses this operation's boundary.
Choose an Original proposal, option or response button to inspect the cited
item in the timeline. The dashboard checks the pinned source again before
jumping by event and item. If it changed, use Back to decision and reopen
the session to reload. Escape or Back to decision restores the selected
decision, control and scroll position. Back to session returns to the
original filtered session. No citation or session key enters the URL.

Run `sh tests/browser-suite.sh evidence 2` after a build to exercise
duplicate text, a delayed reply across 640 records, keyboard return, a
language switch, a second session and recovery after synthetic file removal.
Corrections follow in #112.

After building, run `sh tests/browser-suite.sh decisions 5` for the offline
CLI and worker comparison with keyboard return and a language change.
See [page review](qa/page-coverage.md) for paired screenshots.

### Correct an extracted rationale

In a local Decision Review, select a decision and choose Edit rationale. Save
a replacement or press Escape to cancel. Original evidence stays visible.
Exclude from selection removes the decision from future analysis selection.
An excluded item stays in this review. Undo its exclusion before editing it again. Each
undo restores only the selected decision and advances the session correction
revision. A stale edit requires reloading the decisions. The local cache holds
the overlay. The source records and past runs are unchanged.

Use the synthetic restart test with `sh tests/browser-suite.sh corrections 2`.
After building the app and Storybook, run `node qa/page-review.mjs --decisions`
from apps/dashboard, then add `--japanese`. Compare the Default, Corrected and
Excluded canvases for Pages/DecisionReview with the running app. No correction
data is sent to a server.

### Integrated evidence rehearsal

From the repository root, run `pnpm build`, then
`sh tests/browser-suite.sh rehearsal 3`. The attribution case checks all 48 item selections, source coordinates and tool links across both routes and locales. The navigation cases use offline Chromium
with an English keyboard and Japanese emulated touch. They combine the
synthetic delayed exchange with a missing title, a goal-only start, 120
folded progress entries and one unrelated successful command.

The hour filter must survive a round trip from Overview through Explorer,
the session, Decision Review and both original evidence targets. The
sequence has one choice, one ambiguous answer, one free-text reply and one
unanswered question. None has a linked verification. Acknowledgment of
a request and an unrelated command cannot establish developer verification.
The rehearsal checks the original question and reply coordinates, restored
focus, source bytes and offline behavior.

Run `sh tests/browser-suite.sh evidence 2` for duplicate and stale targets
and `sh tests/browser-suite.sh corrections 2` for exclusion, restart and
undo. Keep the browser checks separate from the final #113 review. Both
teams must inspect the same merged revision, compare app and Storybook
captures in both locales and themes at 360, 1280 and 2326 CSS pixels, and
record any attribution errors by state before deciding GO. These synthetic
checks do not verify live provider sessions.

## Growth

Open Growth in a local workspace after evaluating sessions. Select weekly
(Monday start) or monthly activity periods, an optional profile and UTC
dates. Range limits apply before computing the means. Choose a comparison
group and a metric to inspect its sample sizes and scores. The chart leaves
gaps for periods without comparable results. Undated sessions appear below
and never contribute to a dated sample.

Choose a session in the table to open the revision that was evaluated.
If a newer revision determined the activity date, the link still opens
the evaluated revision. An unavailable revision stays unavailable.
Use **Back to Growth** or Escape to restore your place.

The change under each period start compares mean scores with the immediately
preceding calendar week or month in the same group. **No change** requires two
equal observed scores. A missing score or a skipped period has no numeric
change. Expand **Not comparable** to see which criteria differ. Review the
groups below the table for profile, model, coverage, weights and scored
metrics. Identical percentages can cover different metrics.

**Excluded attempts** counts evaluations outside the selected dated sample.
Earlier completed runs, other comparison groups, status, dates and profile
filters account for exclusions. These are attempt counts. Avoid adding them
to the session counts in the table.

## Synthetic mentoring walkthrough

After installing Chromium and building the workspace, run
`sh tests/browser-suite.sh mentoring 3` at the repository root. The suite
creates an isolated temporary index, records attempts through the SDK and
opens the production offline dashboard. No provider account is needed.

- Two default-profile scores of 50 yield one sample in each UTC week
  starting January 26 and February 2, 2026. The monthly buckets start
  January 1 and February 1. The earlier duplicate run is excluded.
  A deterministic local evaluator scores only validation (20) and only
  risk (80) on a second profile with equal weights. Both groups have
  50% coverage. Comparing them would incorrectly show a 60-point gain.
  Check the CLI groups, visible table, explanation, language switch and
  keyboard focus after returning from a session.
- Without the second timestamp, expect one dated sample and one separate
  undated session. A single sample cannot establish a trend.
- Save a private memo on a session without decisions. In another session
  select the first and third decisions, edit the third, move it first,
  switch language, save and restart. Check ordered IDs and original edits,
  verify the memo remains separate, then delete only the memo draft.

The suite checks input bytes, Growth CLI output, and unexpected browser
requests, console events, errors, sockets and downloads during interaction.
The launcher enforces offline mode during startup. The suite does not test
sharing, final exports or live providers. Record visual inspection and both
teams' verdicts separately against the merged revision.

### Offline PNG writer

With the workspace built and the pinned Playwright Chromium installed, run
`sh tests/browser-suite.sh png 3` at the repository root. The Node-only
`renderPng` writer runs inside `gate.render(key, receipt, "png", writer)`.
Pass a callback such as `share => renderPng(share, "dark")` to select dark
ink and paper colors. The default is light. It returns bytes in memory.

Only approved topics and questions enter a fresh offline document. The
writer uses the bundled Inter font and local fallback fonts for Japanese.
The image is 1200 pixels wide. Sheets over 16384 pixels tall fail instead
of silently cropping text. Choose fewer topics and review again in that
case. The tests decode both themes, compare changes at the final glyphs
of long labels, check the image dimensions and reject auxiliary chunks.

### Save from Export Studio

Open an indexed session and choose **Export** in the transcript toolbar.
Select topics, review their exact text for the selected format and choose
**Approve preview**, then **Save file**. Choose a new file name. A supporting
browser opens its local picker and reports cancellation or completion. A
picker may create an empty file before rendering. Trace refuses a nonempty
file. Other browsers handle a download and Trace reports only the request.
Check the browser download list for completion. No destination path goes to
the worker. PNG rendering requires the pinned Playwright Chromium build.

Allow popups to open an isolated presentation. It receives only the approved
projection using its own short-lived link on another loopback origin. Revoke
before leaving. The viewer checks for revocation periodically, so keep it
visible and verify closure before switching to private material. A suspended
browser may delay the check. Never share the whole desktop.

The headless compatibility launcher uses an injected picker for tests.
The CLI uses exclusive file creation.

The CLI and dashboard use the [same four writers](../cli/README.md#review-and-save-a-local-file).
Revoke approval or leave Studio to cancel an active review. Files already
saved are independent copies and cannot be recalled.
