# Reviewing dashboard pages

The `pages` registry in [src/pages/index.ts](../src/pages/index.ts)
defines the inventory, including fallback and presentation-only routes.
Import a named component through `./PageName/index.js` and add an explicit
route property. Keep the shell's typed route mapping and tests in sync.
Add the route, default story ID and ready selector to
[page-review.mjs](page-review.mjs) for paired captures.

Inside `src/pages/PageName/` keep these files together.

| File | Evidence |
| --- | --- |
| PageName.tsx | Render the page with the production shell and use the imported SCSS Module. |
| PageName.module.scss | Scope layout and responsive rules to the page. Reuse the shared tokens. |
| index.ts | Re-export the named component and `type PageNameProps` from the page. |
| PageName.test.tsx | Import the barrel, render with Testing Library and assert primary actions, keyboard navigation and state changes. |
| PageName.stories.tsx | Set the title to Pages/PageName, component to the barrel export and route to the registry key. Export a typed Default story and representative states. |

Use deterministic synthetic fixtures and isolated clients. Include loading,
empty, unavailable, error, partial, very long and Japanese content where
relevant. Include permission and revocation states for private data. State
changes in one preview must never authorize another.

## Automated checks

From the root with the pinned Node, pnpm and Chromium, run

```sh
pnpm install --frozen-lockfile
pnpm --filter @trace-internal/dashboard exec playwright install chromium
sh tests/pages.sh
pnpm build
```

The browser workflow runs on pull requests and main. It checks registry
imports and all five files, runs the collected page tests with no skips,
builds the private static catalog and checks each story's component in
the generated index. Disposable copies exercise missing and empty files,
missing props or value exports, missing test evidence, unregistered stories, the wrong component and an
added route without a page. Check the reported route and relative path.
For local raw diagnostics, run `pnpm exec vitest run apps/dashboard/src/pages`
or `pnpm --filter @trace-internal/dashboard build-storybook`.

Offline Chromium waits for each story and its play function to finish.
Every default runs in light and dark at 360, 1280 and 2326 CSS pixels.
Other stories run at 360 dark and 1280 light. The checks reject page
errors, missing or hidden page bodies, wrong routes, external requests, horizontal overflow and missing production
fonts or theme tokens. Upgrading Storybook requires rechecking the
generated index and the preview channel's storyFinished event.

## Human review

Run `(cd apps/dashboard && node qa/page-review.mjs)` after the builds.
This opens the application and catalog locally and writes candidate
images and a manifest to a fresh ignored `apps/dashboard/.trace/page-review/`
subdirectory. Never publish the catalog or automatically approve or
replace screenshot baselines.

Inspect each app and story pair at both themes and all three widths.
Review heading hierarchy, excessive whitespace, chart labels and bars,
clipping, contrast, visible keyboard focus, long Japanese labels and
recovery actions. Exercise the primary action and its edge states. Fix
defects, rebuild and inspect again. In the PR record the tested SHA,
route, story IDs, behavior cases, browser, viewports, relative screenshot
references, intentional differences and any unresolved risks. Carry the
same evidence to the integration gate on merged main.

### Scoped Decision Review

The registry key `review` is an in-memory destination within a local
session. No URL encodes the selected revision. Run the paired harness
with `--decisions` and again with `--decisions --japanese` after the
app and Storybook builds. The harness opens the synthetic delayed-reply
session in the offline worker, invokes Decision Review and compares it
with `pages-decisionreview--default`. Check the selected response, the
unknown rationale, and the absence of a verification claim in both themes.
Also inspect the Ambiguous, Long Proposal, Outcomes and Lifecycle stories.

### Session Skill Map

Open a local session in Overview or Session Explorer and choose Skill Map.
The registry key `skills` uses the selected session and revision in memory.
Its default profile shows unassessed criteria without running an evaluator.
The custom examples supply previously scored synthetic reports to the local
read-only client. They do not evaluate the delayed-reply history.

After both builds run `node qa/page-review.mjs --skills` and repeat with
`--japanese` from the dashboard. Compare `pages-skillmap--default`, `--partial`,
`--zero`, `--insufficient` and `--long-label` with the running app in each
theme and viewport. Run `node qa/replay-review.mjs --exchange` in both languages
to compare the two owning Session Detail views. Check the arrow on each
observed criterion, evidence in the matching table, and the difference
between zero, insufficient evidence and an unevaluated profile. The
`skills` offline suite follows a citation from either owner and tests return
focus after a language switch and after removing the synthetic source.

### Session evaluation

Run `node qa/evaluation-review.mjs` after the dashboard and Storybook
builds and repeat with `--japanese`. In each theme at 360, 1280 and 2326
CSS pixels, compare the Skill Map route with `pages-skillmap--profile-selection`,
`--confirm-evaluation`, `--applied-profile`, `--reweighted`, `--failed-rerun`
and `--in-progress`. The app uses the offline worker and a synthetic
team profile. The final two states override the run response for controlled
delay and failure, retaining the real prior result. Check the modal focus
ring, previous profile, unchanged evidence labels and weighted coverage.
Use `sh tests/browser-suite.sh evaluation 3` from the repository root to
verify changed prompt refusal, recovery, late results and cancellation.

### Growth

Open the local `#growth` route and compare it to `pages-growth--default`.
After the production and Storybook builds, run these commands in
`apps/dashboard`.

```sh
node qa/page-review.mjs --growth
node qa/page-review.mjs --growth --japanese
```

In the Growth captures, also compare `pages-growth--flat`,
`pages-growth--coverage-mask` and `pages-growth--incompatible`. Check that the
flat period with one then three scores of 61.2 shows no change, equal percentages with different scored
metrics are separate and the disclosure explains incompatible criteria.
Change groups and verify the exclusion counts follow the selected group.

The paired harness supplies identical synthetic score reports to the
application and the stories. Check the gap between January and February,
the observed zero, the monthly mean, the unscored axis, the separate
undated sessions and empty and unavailable results. Inspect the date
columns and the keyboard focus on each session link. Run
`sh tests/browser-suite.sh growth 1` from the repository root to verify
persisted runs through the production worker without report substitution.

### Selected discussion topics

Run `node qa/page-review.mjs --decisions` and repeat with `--japanese`.
Compare the review route and its selected-topics preview with the private
oneOnOne route (pages-oneonone--default). Check the suggested question,
session revision, removal action and return control. Neither the session
key nor selected IDs appear in a URL. Run `sh tests/browser-suite.sh decisions 6`
from the root to verify source coordinates, keyboard return and session isolation.

### Private 1on1 editor

Run the Decision Review captures above. The oneOnOne destination also covers
pages-oneonone--choose-session, --memo-only and --saved-memo. Default opens
the explicitly selected suggestion and its question in editable fields.
Compare the selected revision, save state, order controls and separation of
memo and discussion text. Run `sh tests/browser-suite.sh agenda 2` for
keyboard cancellation, offline restart, correction conflicts and deletion.

### Session export review

Run `node qa/page-review.mjs --studio` from the dashboard after building
the catalog and production app. Repeat with `--japanese`. The studio view
is session-bound and has no direct hash. Compare pages-exportstudio--default,
--redacted, --mermaid and --approved with the worker-backed session.
Check the export-entry stories for Overview, SessionExplorer and Growth
against the same synthetic detail on each route. Confirm that only one Export
control appears and the private session identifier sits outside the preview.

Run `sh tests/browser-suite.sh studio 3` from the root. Check keyboard focus
after reviewing and cancelling, rejection after a draft change, and exact
agreement between the visible fields and a test writer for all four file
formats. No test writer is installed in the production client.

For file delivery, the same `--studio` runs also compare
`pages-exportstudio--saved`, `--cancelled` and `--save-failed` after explicit
review and approval. Check **Save file** and **ファイルを保存**, the retry message,
and keyboard focus on **Review preview** after a failed write. The harness
chooses temporary destinations and never opens a system dialog.
Run `sh tests/browser-suite.sh file-export 6` to compare all four outputs
with CLI bytes and exercise cancellation, existing files, partial staging,
revocation and fresh piped confirmation.

### Synthetic desktop comparison (#72)

After building production and Storybook, run `node qa/page-review.mjs --design`
from the dashboard. This separate Japanese light run verifies 1440×1070 CSS
pixels, zoom and device scale 1, top scroll, and paired geometry for indexed
Overview, directory preview and connected Detail. Each geometry tuple holds
left, top, width, height, font size and weight in that order. The log entry
rectangle includes metadata. Inspect the prompt itself separately. Full-page
captures can extend below the viewport. The report contains the commit and
Chromium revision. Inspect every discrepancy before any design decision.
Keep the original offline and isolated from this synthetic runner. Run both
indexed language passes separately for the responsive matrix.
