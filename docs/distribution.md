# Distribution decision for [#7](https://github.com/morshoto/trace/issues/7)

## Maintainer decision

Pending. The [initial commit](https://github.com/morshoto/trace/commit/d0d38ea)
already includes the [MIT license](../LICENSE). Keep it unchanged while the
maintainer confirms the license, npm package and executable in #7. Link that
confirmation here before assigning release metadata. All four manifests are
private, use internal names and expose no executable.

## Name checks on 2026-12-29

| Candidate | Public npm registry | Executable on macOS PATH |
| --- | --- | --- |
| trace | 200, occupied | System command present |
| trace-mentor | 404 | No match |
| trace-devlog | 404 | No match |
| @morshoto/trace | 404 | Use a separate unscoped executable |

Recommend **trace-mentor** for both package and command to make the mentoring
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

Recommend retaining [MIT](https://opensource.org/license/mit) for continuity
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
