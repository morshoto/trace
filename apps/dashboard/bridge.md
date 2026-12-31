# Local dashboard bridge

Run the [CLI example](../cli/README.md#open-an-indexed-workspace-offline).
The default launcher serves the built application on 127.0.0.1 and opens
the private launch link. Vite uses the same API in development. See
[Browser transport v1](../../docs/TRD.md#browser-transport-v1). Only the
headless compatibility launcher uses Playwright bindings and the synthetic
origin. Both pass the chosen root and cache to the worker at startup. The
page cannot change them.

The read-only bridge uses v2 Result and Key. A list request returns one
key and an opaque cursor. Follow that cursor within the same snapshot.
A detail request carries a provider, ID and revision. It returns the
matching private session, activity, optional reader details and capability.
Review history and consent fields on the synthetic client have no live
counterpart here. Private inspection may include message and tool text.
Do not reuse the result as a presentation or export payload.

Session Explorer adds a search request using the SDK SessionQuery and
SessionPage types. Unsupported operations and extra fields fail closed.
A stopped worker rejects outstanding work as stale. Each launch gets a
new worker, request counter, pending map and isolated browser context.

Run `pnpm exec vitest run apps/dashboard/src/bridge.test.ts` to compare
both pages, detail identities and errors with the v2 double. After the
workspace build, run `sh tests/browser-suite.sh local 3` for the built
command, invalid startup, cancellation, offline browser, snapshot change
and worker restart. All examples and checks use synthetic data.

## Indexed Overview

Open Overview from the offline dashboard to read aggregate counts and
the five most recent matching sessions. Provider and inclusive UTC activity
dates use the same SDK statistics as CLI stats. Select a day or **View
matching sessions** to open Explorer with activity dates. Use a recent
row to inspect that specific revision. Recent event counts and last
activity describe the full session.

The worker accepts only provider, from and to inside the stats filters.
It verifies the pinned snapshot before and after the shared SDK replay.
The browser receives counts, daily buckets and recent metadata. Unknown
dates appear in unfiltered totals and have no chart bar. Usage coverage
counts sessions with any observation, so token totals may be partial.
An empty index stays empty. After a resync, reopen the dashboard.

After the workspace build, run `sh tests/browser-suite.sh overview 7`.
The tests compare visible values to the built CLI, exercise both themes,
open a day spanning a UTC boundary and reject stale or invalid requests.

The indexed chart shows the full UTC date and exact count on each row.
It gives nonzero bars a two-pixel minimum so a single event stays visible
beside 10,000. Use Tab to scroll to another day and Enter to open Explorer.

After building the app and Storybook, run
`cd apps/dashboard && node qa/page-review.mjs --indexed`. This adds fresh
synthetic CLI indexes, the offline worker and matching Storybook captures
to the standard page review. Compare the indexed, empty, multi-month and
activity-day pairs plus the Japanese and extended-range stories. All
captures stay local and require manual review.
