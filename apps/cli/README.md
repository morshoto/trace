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
Both commands require disjoint directories. Sessions reads cached metadata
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
