# Trace

Trace is a local-first workspace for reflecting on AI-assisted development
and preparing engineering mentoring conversations.

**Project status** — The local development build includes a CLI and an
offline dashboard. Both can [review and save selected topics](apps/cli/README.md#review-and-save-a-local-file)
using the shared SDK. There is no public package. See the
[product requirements](docs/PRD.md) and [roadmap](docs/ROADMAP.md).

For a private candidate archive, follow the [offline installation and removal guide](docs/candidate.md). It includes an invented two-session exercise.

## Start from a clean clone

Use Git, a POSIX shell, Node.js 22.24.0 (see .node-version) and pnpm 10.28.0
(see package.json). Install the pinned Node version with your version manager.
With Corepack available, run `corepack enable pnpm` if you need a pnpm shim.
The first install requires registry access. No provider credentials are needed.

```sh
git clone https://github.com/morshoto/trace.git
cd trace
node --version
pnpm --version
```

Use `nvm use` with the checked-in .nvmrc or activate the same Node release
through your version manager. If pnpm reports ERR_PNPM_UNSUPPORTED_ENGINE,
check `command -v node`, `node --version`, `command -v pnpm` and
`pnpm --version` from the workspace and apps/dashboard. For Nix, put
the profile bin directory ahead of other Node installations for this shell
with `export PATH="$HOME/.nix-profile/bin:$PATH"` if that profile provides
the pinned version. Open a fresh shell after changing your version manager.
The workspace enforces the exact Node pin for installs and package scripts.

## Open the full dashboard

After activating Node 22.24.0, run these commands from the project root.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

You can also run `pnpm run dev` from `apps/dashboard` after installation.
Trace opens your default browser on loopback with a fresh synthetic workspace,
the local worker and Vite hot reload. If the browser stays closed, use the
private launch link printed in your terminal. Never share the link or log it.
Stop with Ctrl+C. Use `pnpm dev:demo` for the frontend-only sample, or
`pnpm storybook` for components. See [dashboard options](apps/dashboard/README.md)
for explicit input, browser requirements and troubleshooting.

### Open your own Codex sessions

Stop the sample server and run `pnpm dev -- --codex` from the project root.
This explicitly selects the sessions directory under CODEX_HOME (default
`~/.codex/sessions`). Native dated rollout JSONL files are read in place.
For a smaller authorized selection, use `pnpm dev -- --root DIR --cache OTHER_DIR`.
Keep the private cache outside the source and repository. By default Codex
mode persists a separate `.trace-codex-<source hash>` directory in your home.
Use `--cache DIR` to choose its location. Restart to index new sessions.
Open the new private launch link. Check for **Local workspace** instead of
**Synthetic workspace**. Missing or empty selected inputs never load samples.

## Verify the workspace

Run the following from the project root.

<!-- checks:start -->
```sh
pnpm install --frozen-lockfile
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm build
```
<!-- checks:end -->

Biome checks lint and formatting without rewriting files. TypeScript checks
source types without requiring prior build output. Vitest runs unit tests.
The build compiles the SDK first, writes each project's dist directory and
checks package privacy and both app imports.

To repeat the checklist and verify a clean Git status, run
`sh tests/onboarding.sh` in a fresh checkout. The hook test prints two
expected diagnostics for invalid synthetic files. The script exits zero on
success. Run `sh tests/quality.sh` separately to verify negative cases for
all four quality checks. See [optional staged checks](docs/hooks.md) for
installation and removal.

## Before starting research

Read the [contributor guide](CONTRIBUTING.md) and
[distribution decision record](docs/distribution.md). Confirm the foundation
issues are closed and check the prerequisites on your roadmap issue.
Choose a track (Codex records, Claude Code branches or evaluation), define
a question, controls and limitations, and prepare synthetic fixtures with
expected results. Get explicit authorization before accessing local records.
Keep original records read-only and outside the repository. Share only
synthetic evidence. Never upload credentials, transcripts or machine paths.

See the [technical handoff](docs/TRD.md) for the v1 contract checks and independent SDK and dashboard examples.
