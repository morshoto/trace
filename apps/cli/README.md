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
