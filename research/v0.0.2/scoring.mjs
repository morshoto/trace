export const profiles = [
  {
    id: "decision",
    version: 1,
    prompt: "Reward explicit choices.",
    weights: [60, 40],
    scores: { adoption: 80, revision: 100, deferral: 60, verification: 100 },
  },
  {
    id: "audit",
    version: 1,
    prompt: "Discount adoption without revision.",
    weights: [40, 60],
    scores: { adoption: 40, revision: 90, deferral: 50, verification: 100 },
  },
];

export function aggregate(values, weights) {
  const possible = weights.reduce((a, b) => a + b, 0);
  let used = 0,
    sum = 0,
    observed = 0;
  values.forEach((value, i) => {
    if (value === null) return;
    observed++;
    used += weights[i];
    sum += weights[i] * value;
  });
  return {
    total: used ? sum / used : null,
    coverage: possible ? used / possible : 0,
    observed,
  };
}

// Narrow, deterministic baseline for the synthetic English examples.
const patterns = [
  [/^I accept /i, "adoption", "explicit acceptance"],
  [/^Instead, use /i, "revision", "alternative selected"],
  [/^Defer /i, "deferral", "explicit postponement"],
  [
    /^I ran .+ and (it passed|saw it pass)\.$/i,
    "verification",
    "reported execution and result",
  ],
];
export function extract(events) {
  return events.flatMap(({ id, actor, text }) => {
    if (actor !== "user") return [];
    const match = patterns.find(([pattern]) => pattern.test(text));
    return match ? [{ id, label: match[1], rationale: match[2], actor }] : [];
  });
}

export function score(findings, profile) {
  const axes = [["adoption", "revision", "deferral"], ["verification"]];
  const values = axes.map((labels) => {
    const scores = findings
      .filter((f) => labels.includes(f.label))
      .map((f) => profile.scores[f.label]);
    return scores.length ? Math.max(...scores) : null;
  });
  return {
    findings,
    values,
    ...aggregate(values, profile.weights),
    externalTokens: 0,
  };
}

export function evaluate(events, profile, corrections = {}) {
  return score(
    extract(events).filter((f) => corrections[f.id] !== "exclude"),
    profile,
  );
}
