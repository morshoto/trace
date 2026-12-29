# Trace

Trace is a local-first workspace for reflecting on AI-assisted development
and preparing engineering mentoring conversations.

**Project status** — v0.0.1 is a contributor checkpoint. The CLI and
dashboard currently build as TypeScript entry points importing a shared SDK.
No public package or runnable product is available. Session sync, inspection,
evaluation, dashboard launch and export are planned. See the
[product requirements](docs/PRD.md) and [roadmap](docs/ROADMAP.md).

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

Confirm the two versions above, then run the following from the project root.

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
