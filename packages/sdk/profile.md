# Evaluation profile v1

Import `defaultProfile` and `EvaluationProfileSchema` from
`@trace-internal/sdk`. Browser consumers can use `@trace-internal/sdk/profile`
without importing the local index. Each call constructs a fresh profile. It
reads no files, starts no evaluator and needs no team configuration.

```ts
const profile = defaultProfile();
const candidate = EvaluationProfileSchema.safeParse({
  ...profile,
  id: "review-demo",
  label: "設計レビュー",
  version: "1.1.0",
});
```

The schema version describes the data shape. The profile ID and version
identify the rubric. The built-in rubric is `trace-default` version `1.0.0`.
When its behavior or anchors change, bump the rubric version. Persist the
resolved prompt and configuration identities separately in run metadata as
described in [Review v1](../../contracts/v1/evaluation.md).

## Criteria

| Stable ID | What a cited developer statement can demonstrate | Insufficient evidence |
| --- | --- | --- |
| reasoning | A mechanism connecting a constraint to a conclusion | A choice without a reason |
| decomposition | Ordered subproblems with a check at the handoff | An assistant-authored plan |
| alternatives | A comparison with tradeoffs and a switching condition | A list of options |
| risk | A concrete hazard, mitigation and recovery trigger | A tool warning alone |
| validation | A prediction, a reported observation and a revised conclusion | A passing tool result alone |
| decisions | An explicit choice, revision or deferral with its scope | An unanswered default |

Each metric has three illustrative anchors. Zero requires observed
counterevidence. Fifty indicates the stated behavior and 100 adds the
specific distinction described by the upper anchor. Intermediate scores
need an explanation. For example, choosing the offline version can support
a decision at 50. It does not explain the choice, establish execution or
authorize another action. Preserve the evidence in its original language.
Treat a reported test as a report, even at the highest validation anchor.

An assessment is about behavior visible in one revision. Leave a metric
null when only an assistant, child, ambiguous source or an excluded record
supports it. Activity, token totals, model identity, tools, skill-file
mentions and response times cannot raise or lower a score. Do not rank
people.

## Data boundaries

Only declared fields are allowed. The resolved `prompt` is text, up to
32,768 UTF-16 code units. The profile and each metric have an `id` and
`label`. IDs are 1–64 ASCII letters, digits, underscores or hyphens.
Prototype keys are reserved. Metric IDs are unique within the profile.
Version strings start with an ASCII letter or digit and also permit dots,
underscores, hyphens and plus signs, up to 64 characters. Labels can use
any language and are limited to 160 UTF-16 code units. Text must contain
non-whitespace content and cannot contain NUL.

Provide 1–64 metrics with a relative `weight` from 0 to 100 and at least
one positive weight. The default assigns 1 to every metric. Each
`scale` is `{ min: 0, max: 100 }`. Supply 2–101 ordered `anchors` with
strictly increasing `score` values including both endpoints, a
`criterion` and an `example`. Each metric also needs an `insufficient`
example. Each of those three text fields permits 2,048 UTF-16 code units.

The only supported aggregation is `observed-weight`, with `missing` set
to `exclude`. Divide the sum of weighted observed scores by observed
weight. Coverage is observed weight divided by configured weight. Return
no total when observed weight is zero. An observed score of zero contributes
its weight.

## Reproduce the calibration

Run `pnpm exec vitest run profile.test.ts profile-consumer.test.ts`, then
`pnpm build`. To repeat only the built SDK check, run
`node --test tests/replay/profile.test.mjs`.

The [labeled controls](../../fixtures/synthetic/evaluation/observations.json)
exercise all six axes through the Codex reader, decision matcher and
Review v1. Expected scores are 50, 100, 50, 0, 100 and 50. Expected
coverage is 100%. Changing only one of six activity signals preserves
the scores and coverage. The empty control has no total and 0% coverage.
Assistant examples followed by one explicit choice give 50 for decisions
alone, with one sixth coverage.

The test matches whole examples from this closed calibration set. It
checks attribution and rubric consistency. It cannot measure how a model
interprets new wording or prove that an external evaluator follows the
prompt. No provider runs during these checks.
