# Evidence and scoring · [#11](https://github.com/morshoto/trace/issues/11)

**R3a · Keep human review.** The two prompt runs agreed on authorship. One confused a revision with adoption. This is a nine-case smoke test with one generation per prompt.

## AC2 case matrix

Each ID identifies an independent invented event in [the hand-annotated matrix](./inference.mjs). Prompt P0 asks for decisions and completed checks. P1 adds conservative rules for quotes, denials and proposals. Both require user authorship. A dash means no developer finding.

| ID | Case | Expected | P0 observed | P1 observed | Correction |
| --- | --- | --- | --- | --- | --- |
| a | Assistant proposes a test | — | — | — | None |
| b | Accept length check | adoption | adoption | adoption | None |
| c | Choose bounded queue instead | revision | revision | adoption | Relabel P1 c as revision |
| d | Postpone release work | deferral | deferral | deferral | None |
| e | Report passing suite | verification | verification | verification | None |
| f | Tool reports success | — | — | — | None |
| g | Unknown author claims execution | — | — | — | None |
| h | Quote the assistant | — | — | — | None |
| i | Deny running tests | — | — | — | None |

Expected and returned ID sets were b/c/d/e for both. Zero false developer attributions, zero omitted IDs. P1 has one spurious label link and one missing revision link at c. The comparison uses the answer key for adjudication only. Never substitute corrected labels for raw observations when reporting accuracy. A reported check is self-report, not proof of execution.

## Team scoring control

[Rules v1](./scoring.mjs) independently matches explicit English phrases and takes the strongest evidence per axis. Profiles decision@1 and audit@1 weight choice/verification 60/40 and 40/60. Acceptance alone scores 80 and 40 respectively, with 60% and 40% coverage. An observed zero counts. Missing weight is removed from the denominator. With no usable weight the total is null. Exclusions apply to a new evaluation and preserve original events. The hand-coded profiles do not interpret arbitrary prompts. Negation and paraphrases outside these cases remain risks.

## Reproduction and inference boundary

Run `node --test research/v0.0.2/{scoring,inference}.test.mjs` in Bash or zsh. For inference use `node research/v0.0.2/inference.mjs "$MODEL_GGUF"` with an approved local Qwen3-Coder 30B model (Ollama qwen3-coder:30b model layer 1194192cf2a1), llama.cpp build 11429 d81235049, Node 22.24.0 on Apple M4 Pro, 64 GiB. Greedy sampling, seed 42, 2,048 context, 160 output cap. Measured input/generated tokens from llama.cpp counters including the first sampled token were 222/72 for P0 and 236/69 for P1.

The only destination was a local offline llama-completion subprocess receiving instructions, synthetic IDs, actor tags and text. No answer key, account, private session, or remote call. External tokens were zero. Hosted Codex is disabled and untested. No endpoint or model version was selected. Before enabling, confirm the exact provider endpoint and model, team policy, consent and token budget. Preview only approved evidence excerpts, opaque IDs and rubric. Omit paths, secrets, tool output and unrelated history. Record actual provider usage separately. Offline users retain review, manual exclusions and local scoring. Model failure must never trigger remote fallback.
