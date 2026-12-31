# Distribution decision for [#7](https://github.com/morshoto/trace/issues/7)

## Maintainer decision

[Maintainer confirmation](https://github.com/morshoto/trace/issues/7#issuecomment-8181509105) on 2026-12-29.

Retain MIT and the [original license](../LICENSE).
Use `trace-mentor` for the npm package and CLI executable.
The CLI manifest records the name and license. Keep all workspace packages
private and omit the bin entry until a runnable command exists.

## Name checks on 2026-12-29

| Candidate | Public npm registry | Executable on macOS PATH |
| --- | --- | --- |
| trace | 200, occupied | System command present |
| trace-mentor | 404 | No match |
| trace-devlog | 404 | No match |
| @morshoto/trace | 404 | Use a separate unscoped executable |

Selected **trace-mentor** for both package and command to make the mentoring
purpose clear. Use **trace-devlog** as a fallback, or the scoped package
with trace-mentor if scope access is confirmed. No package was claimed.
A missing registry entry does not guarantee publication rights. PATH results
apply only to the tested environment. Repeat on supported systems before release.

```sh
for name in trace trace-mentor trace-devlog @morshoto/trace; do
  curl -sSL -o /dev/null -w "$name %{http_code}\n" "https://registry.npmjs.org/$name"
done
for name in trace trace-mentor trace-devlog; do
  if command -v "$name" >/dev/null; then echo "$name present"; else echo "$name absent"; fi
done
```

## License comparison and dependency review

Retain [MIT](https://opensource.org/license/mit) for continuity
and simple redistribution with the copyright and permission notice.
[Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0) offers an explicit
patent grant and termination terms. Redistribution requires the license,
relevant notices, identification of modified files and applicable NOTICE
attributions. Changing terms would require reviewing contributor rights.

After a frozen install on macOS arm64, `pnpm licenses list --json` reported
development tools under MIT, MIT OR Apache-2.0 (Biome), Apache-2.0
(TypeScript and expect-type), [ISC](https://opensource.org/license/isc-license-txt)
and [BSD-3-Clause](https://opensource.org/license/bsd-3-clause) (source-map-js).
There are no external production dependencies. If redistributing code, preserve
the applicable licenses and notices, including ISC permissions and BSD conditions
and disclaimers. Do not imply BSD contributor endorsement. Record the selected
license for dual-licensed components.

Before packaging, inspect the actual tarball, platform dependencies and bundled
code for additional notices. Repeat the inventory and review any changes.
Run `sh tests/distribution.sh` to check foundation metadata.

## Local-only 0.1.0 trial

On 2026-12-31 the public registry returned HTTP 404 for `trace-mentor`
and the test shell had no executable by that name. Recheck both before
publication. This observation reserves no name and establishes no rights.

Keep workspace manifests private. After a frozen install and `pnpm build`,
run `node scripts/package.mjs "$EMPTY_PRIVATE_DIRECTORY"` to stage a
publishable archive outside the checkout. The build substitutes a
local-only SDK adapter and checks the bundle's input graph. Run
`node --test tests/package.test.mjs` and
`node --test apps/dashboard/qa/browser-parity.mjs` to inspect a trial pack
and verify offline installation, refusal of unsupported evaluators and the
connected browser. The [shipped readme](package.md) covers prerequisites
and rollback. Check the manifest, dependency notices and contents again
at [freeze](https://github.com/morshoto/trace/issues/145) on integrated main.
Trial bytes are ineligible for publication.
