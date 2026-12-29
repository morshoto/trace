# Private dashboard

From the repository root with Node 22.24.0 and pnpm 10.28.0, run
`pnpm install --frozen-lockfile` once with registry access. Then disconnect.

- Develop with `pnpm --filter @trace-internal/dashboard dev`.
- Build with `pnpm build`. Browser assets go to `apps/dashboard/dist/web`.
- Run `pnpm --filter @trace-internal/dashboard preview` and open the
  printed loopback URL. Reload while disconnected. Stop with Ctrl+C.

Both servers bind to 127.0.0.1. Preview serves static assets only.
The page uses bundled scripts and system fonts. Synthetic inputs only.
The separate dist/index.js entry keeps the workspace SDK import check.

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

Run `sh tests/browser-suite.sh explorer 4` after the regular build.
The QA bundle alone accepts a synthetic search probe for exercising 1,000
rows, delayed responses, partial reads, failures and stale cursors.
