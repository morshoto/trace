import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import {
  codexReader,
  readCorrections,
  writeCorrection,
  syncSessions,
  createSessionBrowser,
  defaultProfile,
  reweightScores,
  scoreProfile,
  scoringEvidence,
  resolveExcerpt,
  type CorrectionOverlay,
  type ReplayV3,
} from "./index.js";

function exchange() {
  const result = codexReader.read(
    readFileSync(
      new URL(
        "../../../fixtures/synthetic/v3/codex-log.jsonl",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  if (!result.ok || !result.log) throw Error("fixture");
  const log = result.log;
  const overlay: CorrectionOverlay = {
    key: log.key,
    scope: "a".repeat(64),
    revision: 0,
    entries: [],
  };
  return { log, overlay };
}

function setup() {
  const { log, overlay } = exchange();
  const profile = defaultProfile();
  profile.id = "team";
  profile.metrics = [
    { ...profile.metrics[3], weight: 60, label: "影響" },
    { ...profile.metrics[4], weight: 40 },
  ];
  const e = log.events.find((e) => e.kind === "prompt")!;
  e.text = "An interruption duplicates orders. Stop on a duplicate.";
  const [prompt] = scoringEvidence(log, overlay);
  const observations = [
    {
      id: "validation",
      score: null,
      evidence: [],
      explanation: "No observed test",
    },
    {
      id: "risk",
      score: 80,
      evidence: [prompt.id],
      explanation: "Named a failure and mitigation",
    },
  ];
  const evaluate = () => scoreProfile(profile, log, overlay, observations);
  return { log, overlay, profile, observations, evaluate };
}

test("observed weight omits missing scores and retains zero", () => {
  const { log, observations, evaluate } = setup();
  const result = evaluate();
  expect(result).toMatchObject({
    key: log.key,
    profileId: "team",
    profileVersion: "1.0.0",
    status: "complete",
    observed: 1,
    total: 80,
    coverage: 0.6,
    correctionRevision: 0,
    metrics: [
      { id: "risk", label: "影響", score: 80, weight: 60 },
      { id: "validation", score: null, weight: 40, evidence: [] },
    ],
  });
  expect(resolveExcerpt(log, result.metrics[0].evidence[0])).toMatchObject({
    role: "developer",
    confidence: "observed",
    text: "An interruption duplicates orders. Stop on a duplicate.",
  });
  observations[1].score = 0;
  expect(evaluate()).toMatchObject({
    status: "complete",
    total: 0,
    coverage: 0.6,
    observed: 1,
  });
  observations[1].score = null;
  observations[1].evidence = [];
  expect(evaluate()).toMatchObject({
    status: "insufficient",
    total: null,
    coverage: 0,
    observed: 0,
  });
});

test("reweighting preserves observed zeros and isolates previous snapshots", () => {
  const { evaluate, observations } = setup();
  const initial = evaluate();
  const saved = structuredClone(initial);
  const changed = reweightScores(initial, { validation: 3, risk: 1 });
  expect(changed).toMatchObject({ total: 80, coverage: 0.25, observed: 1 });
  expect(reweightScores(initial, { risk: 0, validation: 5 })).toMatchObject({
    status: "insufficient",
    total: null,
    coverage: 0,
    observed: 1,
  });
  changed.metrics[0].evidence[0].end = 1;
  expect(initial).toEqual(saved);
  observations[0].score = 20;
  observations[0].evidence = observations[1].evidence;
  expect(evaluate()).toMatchObject({ total: 56, coverage: 1, observed: 2 });
  expect(reweightScores(evaluate(), { validation: 3, risk: 1 })).toMatchObject({
    total: 35,
    coverage: 1,
  });
  for (const weights of [
    { risk: 0, validation: 0 },
    { risk: 60 },
    { risk: 1, validation: 2, other: 3 },
    ...[-1, 101, Infinity, NaN, "1"].map((risk) => ({ risk, validation: 2 })),
  ])
    expect(() =>
      reweightScores(initial, weights as Record<string, number>),
    ).toThrow();
});

test("only unambiguous main developer evidence resolves, with original Unicode and item coordinates", () => {
  const { log, overlay } = exchange();
  const pool = scoringEvidence(log, overlay);
  expect(pool.map((c) => [c.kind, c.text, c.span.event, c.span.item])).toEqual([
    ["prompt", "Check the dates", "line3", 0],
    ["free-text", "午後", "line9", 0],
    ["choice", "Later", "line9", 1],
  ]);
  for (const c of pool)
    expect(resolveExcerpt(log, c.span)).toEqual({
      role: "developer",
      confidence: "observed",
      text: c.text,
    });
  const profile = defaultProfile();
  const all = profile.metrics.map(({ id }) => ({
    id,
    score: null as number | null,
    evidence: [] as string[],
    explanation: "Missing",
  }));
  const one = (id: string, score: number) =>
    scoreProfile(
      profile,
      log,
      overlay,
      all.map((m) =>
        m.id === id
          ? { id, score, evidence: [pool[2].id], explanation: "Choice" }
          : m,
      ),
    );
  expect(one("decisions", 50)).toMatchObject({ total: 50, coverage: 1 / 6 });
  for (const id of [
    "reasoning",
    "validation",
    "risk",
    "alternatives",
    "decomposition",
  ])
    expect(() => one(id, 50)).toThrow();
  expect(() => one("decisions", 100)).toThrow();
});

test("assistant suggestions, goals, tools, unresolved replies and unknown authors give no score", () => {
  const { log, overlay } = exchange();
  log.events = log.events.filter(
    (e) => e.kind !== "prompt" && e.kind !== "question",
  );
  const event = log.events.find((e) => e.kind === "reply")!;
  Object.assign(event, {
    role: "unknown",
    confidence: "uncertain",
    agent: null,
  });
  expect(scoringEvidence(log, overlay)).toEqual([]);
  const result = scoreProfile(defaultProfile(), log, overlay, []);
  expect(result).toMatchObject({
    status: "insufficient",
    coverage: 0,
    observed: 0,
    total: null,
  });
  expect(
    result.metrics.every(
      (m) =>
        m.score === null &&
        !m.evidence.length &&
        m.explanation === "No eligible developer evidence.",
    ),
  ).toBe(true);
  Object.assign(event, {
    role: "developer",
    confidence: "observed",
    agent: "worker",
  });
  expect(() => scoringEvidence(log, overlay)).toThrow();
});

test("missing, extra, repeated or foreign claims cannot be repaired by an explanation", () => {
  const { log, overlay, profile, observations } = setup();
  const [missing, risk] = observations;
  for (const rows of [
    [risk],
    [risk, risk],
    [risk, missing, missing],
    [],
    [{ ...missing, evidence: risk.evidence }, risk],
    ...[
      { score: 101 },
      { score: -1 },
      { score: Infinity },
      { score: "80" },
      { id: "other" },
      { explanation: " " },
      { event: "line9" },
      { evidence: [] },
      { evidence: ["line9"] },
      { evidence: [...risk.evidence, ...risk.evidence] },
    ].map((fields) => [missing, { ...risk, ...fields }]),
  ])
    expect(() => scoreProfile(profile, log, overlay, rows)).toThrow();
  for (const key of [
    { ...log.key, revision: 3 },
    { ...log.key, id: "other" },
    { ...log.key, provider: "claude" as const },
  ]) {
    expect(() =>
      scoreProfile(profile, { ...log, key }, overlay, observations),
    ).toThrow();
    expect(() =>
      scoreProfile(profile, { ...log, key }, { ...overlay, key }, observations),
    ).toThrow();
  }
  for (const changed of [
    { scope: "b".repeat(64) },
    { revision: 1 },
    { revision: -1 },
    { revision: 1, entries: [{ decisionId: "other", excluded: true }] },
  ])
    expect(() =>
      scoreProfile(profile, log, { ...overlay, ...changed }, observations),
    ).toThrow();
  log.events.find((e) => e.kind === "prompt")!.text =
    "Different text at the same key.";
  expect(() => scoreProfile(profile, log, overlay, observations)).toThrow();
});

test("an edit replaces context separately, exclusion removes the whole response and undo requires fresh IDs", () => {
  const { log, overlay } = exchange();
  log.events = log.events.filter((e) => e.kind !== "reply");
  const add = (role: "assistant" | "developer", text: string, order: number) =>
    log.events.push({
      kind: "message",
      role,
      text,
      event: "m" + order,
      source: { segment: 1, line: order, block: null },
      time: null,
      order,
      item: 0,
      agent: null,
      confidence: "observed",
    });
  add("assistant", "I propose an archive.", 10);
  add("developer", "I accept this proposal because space is limited.", 11);
  const before = scoringEvidence(log, overlay);
  const id = "d_m10_0";
  const amended = {
    ...overlay,
    revision: 1,
    entries: [{ decisionId: id, text: "New context" }],
  };
  const edited = scoringEvidence(log, amended);
  expect(edited[1]).toMatchObject({
    text: "I accept this proposal",
    correction: "New context",
    kind: "statement",
  });
  expect(resolveExcerpt(log, edited[1].span).text).toBe(edited[1].text);
  expect(edited[1].id).not.toBe(before[1].id);
  expect(
    scoringEvidence(log, {
      ...amended,
      revision: 2,
      entries: [{ decisionId: id, excluded: true }],
    }),
  ).toHaveLength(1);
  const undone = scoringEvidence(log, { ...overlay, revision: 3 });
  expect(undone[1].text).toBe(before[1].text);
  expect(undone[1].id).not.toBe(before[1].id);
  expect(() =>
    scoringEvidence(log, {
      ...amended,
      entries: [...amended.entries, ...amended.entries],
    }),
  ).toThrow();
});

test("locale, display grouping and activity metadata never contribute weight", () => {
  const { log, evaluate, profile } = setup();
  const before = evaluate();
  profile.metrics[0].label = "Risk";
  for (const event of log.events) {
    event.time = 888;
    if (event.kind === "progress") event.text = "SKILL.md ".repeat(500);
  }
  log.events.push({
    ...log.events[0],
    kind: "tool",
    role: "tool",
    order: 99,
    event: "more",
    text: "1000 calls",
  } as ReplayV3["events"][number]);
  expect(evaluate()).toEqual({
    ...before,
    metrics: [{ ...before.metrics[0], label: "Risk" }, before.metrics[1]],
  });
});

test("durable edits invalidate earlier selections without manufacturing a new source", async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-weight-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const cache = join(dir, "cache"),
    root = join(dir, "source"),
    file = join(root, "codex-demo.jsonl");
  mkdirSync(root);
  const raw = readFileSync(
    new URL("../../../fixtures/synthetic/v3/codex-log.jsonl", import.meta.url),
    "utf8",
  );
  writeFileSync(file, raw);
  syncSessions(cache, root, () => {});
  const key = exchange().log.key;
  const inspected = await createSessionBrowser(cache, root).inspect(key);
  if (!inspected.ok || !inspected.value.log) throw Error("fixture");
  const log = inspected.value.log;
  const profile = defaultProfile();
  profile.metrics = profile.metrics.slice(-1);
  const initial = await readCorrections(cache, root, key);
  const selected = (overlay: CorrectionOverlay) =>
    scoringEvidence(log, overlay).find((c) => c.kind === "choice");
  const claims = (id: string) => [
    {
      id: "decisions",
      score: 50,
      evidence: [id],
      explanation: "Selected the second option.",
    },
  ];
  const prior = claims(selected(initial)!.id);
  const first = scoreProfile(profile, log, initial, prior);
  expect(first.total).toBe(50);
  const target = { decisionId: "d_line5_0", scope: initial.scope };
  const edited = await writeCorrection(cache, root, key, {
    ...target,
    expectedRevision: 0,
    op: "replace",
    text: "Updated context",
  });
  expect(selected(edited)).toMatchObject({
    text: "Later",
    correction: "Updated context",
  });
  expect(() => scoreProfile(profile, log, edited, prior)).toThrow();
  const refreshed = claims(selected(edited)!.id);
  expect(scoreProfile(profile, log, edited, refreshed)).toMatchObject({
    total: 50,
    correctionRevision: 1,
  });
  await writeCorrection(cache, root, key, {
    ...target,
    expectedRevision: 1,
    op: "exclude",
  });
  const excluded = await readCorrections(cache, root, key);
  expect(selected(excluded)).toBeUndefined();
  expect(() => scoreProfile(profile, log, excluded, refreshed)).toThrow();
  const last = scoreProfile(profile, log, excluded, [
    { id: "decisions", score: null, evidence: [], explanation: "No choice" },
  ]);
  expect(last).toMatchObject({
    total: null,
    coverage: 0,
    correctionRevision: 2,
  });
  expect(first).toMatchObject({
    total: 50,
    coverage: 1,
    correctionRevision: 0,
  });
  expect(readFileSync(file, "utf8")).toBe(raw);
});

test("a weight-only redraw never crosses the invocation boundary", () => {
  const { profile, log, overlay, observations } = setup();
  const provider = vi.fn(() => observations);
  const initial = scoreProfile(profile, log, overlay, provider());
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValue(new Error("network"));
  try {
    for (const risk of [0, 10, 100])
      reweightScores(initial, { risk, validation: 100 - risk });
    expect(provider).toHaveBeenCalledTimes(1);
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    fetch.mockRestore();
  }
});

test("custom choice criteria use the team scale without guessing semantics from IDs", () => {
  const { log, overlay } = exchange();
  const profile = defaultProfile();
  profile.id = "triage";
  profile.metrics = [
    {
      ...profile.metrics[5],
      id: "selection",
      label: "Response recorded",
      anchors: [
        {
          score: 0,
          criterion: "Contradictory response",
          example: "Keep and delete it.",
        },
        { score: 100, criterion: "One explicit option", example: "Later" },
      ],
    },
  ];
  const choice = scoringEvidence(log, overlay).find(
    (e) => e.kind === "choice",
  )!;
  const result = scoreProfile(profile, log, overlay, [
    {
      id: "selection",
      score: 100,
      evidence: [choice.id],
      explanation: "A single option was chosen.",
    },
  ]);
  expect(result).toMatchObject({
    total: 100,
    coverage: 1,
    observed: 1,
    metrics: [{ id: "selection", evidence: [choice.span] }],
  });
});

test("fractional weights preserve exact endpoints and tiny observed scores", () => {
  const { profile, observations, evaluate } = setup();
  profile.metrics[0].weight = 0.69;
  observations[1].score = 100;
  const scored = evaluate();
  expect(scored.total).toBe(100);
  expect(reweightScores(scored, { risk: 0.69, validation: 0 }).total).toBe(100);
  observations[0].score = 100;
  observations[0].evidence = observations[1].evidence;
  expect(reweightScores(evaluate(), { risk: 1, validation: 3 }).total).toBe(
    100,
  );
  observations[1].score = 0.25;
  observations[0].score = 0.75;
  expect(
    reweightScores(evaluate(), {
      risk: Number.MIN_VALUE,
      validation: Number.MIN_VALUE,
    }),
  ).toMatchObject({ total: 0.5, coverage: 1 });
});
