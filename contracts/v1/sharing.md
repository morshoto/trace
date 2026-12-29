# Trace v1 · sharing · [#16](https://github.com/morshoto/trace/issues/16)

## Verification plan

Bind approval to a nonempty session selection and exact redacted preview. Reject cross-session references, private fields and paths. Inspect every serialized format with two independent AC5 markers.

Run `node --test contracts/v1/sharing.test.mjs` before implementation. Confirm the missing behavior fails, implement it, then refactor and rerun all contract tests. Use only synthetic inputs.

## AC5 field mapping

[Briefing](./examples/briefing.json) is private. Resolve each decision against the named provider, session and revision. Apply exclusions and corrected rationale before selecting editable topics. Block empty, duplicate and unresolved selections. Private navigation, IDs, evidence text, raw logs, scores, history and credentials never belong to Share.

| Consumer | Allowed fields |
| --- | --- |
| Offline HTML, Markdown, PNG and Presentation Mode | Version, topics and questions |
| Mermaid | Version and topics only, with generated node IDs at render time |

These are JSON renderer inputs. Rendering files, escaping renderer syntax and checking image metadata remain product gates. Use a separate window with no dashboard state. Restrict output to short plain prose and mask recognized secrets. Review all text for other sensitive content. Detection cannot recognize arbitrary pasted private prose.

Call `preview(review, draft)` to inspect redacted text in the private UI. Its draft result cannot authorize projection. Call `approve` only after explicit approval of the same inputs. The digest binds the selection, redacted preview and validated review. Any change requires approval again. The receipt is a stale-data check, not authentication. Keep it private and trusted. A consumer must call project or serialize, never treat standalone Share shape validation as permission.
