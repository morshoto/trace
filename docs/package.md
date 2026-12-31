# Trace Mentor

Review local Codex sessions in a private browser dashboard. Version 0.1.0
uses a deterministic local rubric. It does not run Codex CLI or make model
requests. Claude Code support is experimental. MIT licensed.

Use Node.js 22.24.0, npm and a trusted desktop browser. Verify the archive
SHA-256 against the release record before installing in an empty directory.

```sh
npm install --offline --ignore-scripts --no-audit --no-fund ./trace-mentor-0.1.0.tgz
./node_modules/.bin/trace-mentor --version
./node_modules/.bin/trace-mentor help
```

Choose a read-only input directory you are authorized to inspect. Set
`SOURCE` to its absolute path and `CACHE` to a separate private directory
outside the source and any repository. Use one cache per source.

```sh
./node_modules/.bin/trace-mentor sync --root "$SOURCE" --cache "$CACHE"
./node_modules/.bin/trace-mentor dashboard --root "$SOURCE" --cache "$CACHE"
```

Keep the loopback launch link, session data and cache private. Stop with
Ctrl+C before resyncing. PNG export and headless mode require separately
provisioned Chromium for bundled Playwright 1.64.1. No browser download is
performed during installation. Review each export before sharing.

To roll back, stop Trace, run
`npm uninstall --offline --ignore-scripts --no-audit --no-fund trace-mentor`
and verify the executable is gone. Reinstall only an independently verified
archive with its own fresh cache. Uninstall leaves source records, exports,
browsers and caches intact. Removing the cache loses private notes and
evaluation history. Never delete the source to reset Trace.
