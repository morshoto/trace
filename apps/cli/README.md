# trace-mentor development CLI

Run `pnpm build` at the workspace root. Invoke locally without installation.

```sh
node apps/cli/dist/index.js help
node apps/cli/dist/index.js version
```

No arguments, help (-h, --help) and version (-v, --version) print to stdout
and exit 0 without opening session data. The version identifies the development
checkpoint only. Unknown commands, extra options and the reserved sync and
sessions routes print usage to stderr and exit 2. No background service.
Run `node --test apps/cli/commands.test.mjs` after building to repeat the smoke tests.
