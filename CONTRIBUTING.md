# Contributing to Trace

Choose a ready [roadmap](docs/ROADMAP.md) issue and check its dependencies.
From the repository root, replace N with the issue number.

```sh
git fetch origin
git worktree add -b issue-N .codex/worktree/issue-N origin/main
cd .codex/worktree/issue-N
```

For a stack, use the prerequisite branch as the base and identify it in
the PR. Recheck the diff against main when the prerequisite lands.
Commit a failing regression or acceptance test, implement the smallest
passing change, then clean up. Use short conventional commits. Run the
[workspace checks](README.md) and `sh tests/privacy.sh`. Review
`git diff --cached` and `git ls-files` before pushing. Include `Closes #N`,
reproduction steps, limitations and sanitized results. Wait for passing CI
and reviewer approval on the latest revision.

## Ownership and review

Research A reconstructs Codex records, B studies Claude Code branches and
subagents, and C evaluates evidence, scoring and UI latency. Each track
documents methods, supported inputs, limitations and a reproducible synthetic
case. Review feasibility together before freezing contracts.

Team A owns the SDK, indexing, parsers and CLI. Team B owns the dashboard,
accessibility and QA. For shared changes, propose a schema version, explain
compatibility and migration, update synthetic fixtures and golden outputs,
run producer and consumer tests, and obtain approval from both teams.

## Data boundaries

Use invented examples in fixtures/synthetic after review. Never copy real
transcripts, tokens, machine paths, screenshots or local logs into an issue,
PR, fixture, artifact or CI job. Redacting names alone can leave identifying
content. Recreate failures with invented data and inspect the entire output.

Keep authorized source records read-only outside the checkout. Store local
derived data under .trace/ and credentials outside Git. Check paths with
`git check-ignore -v PATH`. Ignore rules cannot protect tracked files or
forced additions. If sensitive data slips in, stop sharing, notify the
maintainer privately and rotate exposed credentials.

## Connected development

After the frozen install, run `pnpm dev` at the root or in `apps/dashboard`.
Keep launch links private. Use `pnpm dev:demo` for disconnected fixtures.
Verify both transports with the [dashboard checks](apps/dashboard/README.md).

## Dashboard page catalog

Use the [NotFound page](apps/dashboard/src/pages/NotFound/) as a working
example. From the repository root with the pinned Node and pnpm versions, run

```sh
pnpm install --frozen-lockfile
pnpm --filter @trace-internal/dashboard storybook
```

Open http://127.0.0.1:6006 and choose **Pages → NotFound → Default**.
Edit the link in Controls, try Long Label, and check the Docs tab. Compare
the canvas with the dashboard's `#missing` route. Use the toolbar to switch
between light and dark and select Phone (360 px), Laptop (1280 px) or Wide
desktop (2326 px). The shared decorator supplies the production frame, fonts,
reset and theme tokens. Test navigation in the app since each story stays
on its selected page.

For each new page create `apps/dashboard/src/pages/<PageName>/` with five files.

- `<PageName>.tsx` exports the named page component and its props. Inject
  data and callbacks so stories and tests can use deterministic synthetic inputs.
- `<PageName>.module.scss` scopes page styles to the component. Use the
  existing theme variables and bundled assets.
- `index.ts` re-exports the named component and public types. Import this
  entry point from the app, stories and tests.
- `<PageName>.test.tsx` starts with `// @vitest-environment jsdom`. Write
  a failing React Testing Library test first, query by role and accessible
  name, exercise keyboard interaction with user-event and clean up after tests.
- `<PageName>.stories.tsx` uses `satisfies Meta<typeof PageName>` and
  `StoryObj<typeof meta>`. Set the title to `Pages/<PageName>`, set
  `parameters.route` to the shell route key, enable `autodocs` and document
  editable args. Provide a Default story and meaningful state variants.

Use synthetic clients only. Keep the catalog local, with telemetry disabled
and no remote assets. Check the static catalog and production bundle separately.

```sh
pnpm exec vitest run apps/dashboard/src/pages
pnpm --filter @trace-internal/dashboard build-storybook
pnpm build
node --test tests/workspace.test.mjs
```

The static catalog lives in ignored `apps/dashboard/storybook-static/`.
Keep stories, test utilities and the Storybook runtime out of shipped assets.

For every changed page, fallback and presentation view, update its stories
and tests. Run `sh tests/pages.sh` and follow the [visual review
checklist](apps/dashboard/qa/page-coverage.md) for all six theme and width
combinations. Record the reviewed SHA and intentional differences.
