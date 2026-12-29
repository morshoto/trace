# Local dashboard bridge

Run the [CLI example](../cli/README.md#open-an-indexed-workspace-offline).
The launcher intercepts packaged asset reads for a synthetic origin in
offline Chromium. Other requests are blocked. Only the dashboard main
frame can reach the Playwright binding. The worker receives its root and
cache once from the host. The page cannot supply either path.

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
