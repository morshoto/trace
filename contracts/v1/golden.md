# Trace v1 · golden · [#18](https://github.com/morshoto/trace/issues/18)

## Verification plan

Load each raw case and compare the resulting dashboard and approved renderer input with separate frozen JSON files. Cover all lifecycle states and both providers. Prove AC5 isolation and fail closed on drift without rewriting source data.

Run `node --test contracts/v1/golden.test.mjs` before implementation. Confirm the missing behavior fails, implement it, then refactor and rerun all contract tests. Use only synthetic inputs.

## D5 fixture consumption

The [golden directory](../../fixtures/synthetic/v1/golden/) contains one dashboard and one share JSON file per raw provider-name. Load the dashboard only inside the private consumer. Review holds normalized events, decisions, corrections and runs. The separate approved projection contains only reviewed topics and questions. Its value is null for empty, pending, error and insufficient cases. This is a fixture policy, not a restriction on viewing earlier results.

The sensitive case leaves FAKE_PRIVATE_A in excluded event text. The consumer adds an unrelated session with FAKE_OTHER_B in its rationale before projecting. Tests compare complete JSON values and reject either marker. Altered approval and state are rejected. These are test approvals for invented data only. No live provider, production renderer or network is involved.

Generate review candidates with `node contracts/v1/golden.mjs "$(mktemp -d)/candidate"`. Never overwrite the approved directory. Compare all 24 pairs and obtain SDK and UI approval before adopting any new expected output.
