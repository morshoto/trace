# Trace v1 · replay · [#17](https://github.com/morshoto/trace/issues/17)

## Verification plan

Generate eight scenarios per provider. Compare independent runs byte-for-byte and against the manifest. Replay IDs and order, verify gaps, child attribution and invented sensitive markers, and refuse existing output paths.

Run `node --test contracts/v1/replay.test.mjs` before implementation. Confirm the missing behavior fails, implement it, then refactor and rerun all contract tests. Use only synthetic inputs.

## Case matrix

Both providers use the same counts. IDs are provider-name for sessions, line plus physical line number for Codex and u plus zero-based ordinal for Claude. Headers do not count as events. These invented envelopes exercise the fixture reader only. The Codex agentId annotation and Claude summary header are fixture conventions.

| Cases per provider | Expected events | Check |
| --- | ---: | --- |
| normal, architecture, research | 3 each | Proposal, developer choice, result |
| debugging | 4 | Tool output stays separate |
| agents | 5 | Child instruction is context |
| large | 1,000 | Sequential IDs and source order |
| incomplete | 4 | Last event is a partial gap |
| sensitive | 3 | Invented FAKE_PRIVATE_A marker |
| empty, insufficient | 0, 1 | Header only or proposal only |
| pending, error | 3 each | Dashboard lifecycle inputs |

Run `node contracts/v1/replay.mjs "$(mktemp -d)/output"` twice. Compare [manifest](../../fixtures/synthetic/v1/manifest.json), byte lengths, SHA-256 and ordered events. Existing directories fail closed. The tests perform both generations in disposable directories. No inference, provider account or personal files are used. Product adapters remain untested.
