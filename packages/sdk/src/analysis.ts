import { isDeepStrictEqual } from "node:util";
import {
  resolveExcerpt,
  type ReplayV3,
  type EvidenceSpan,
} from "./replay-v3.js";
import { createHash } from "node:crypto";
import { setImmediate } from "node:timers/promises";
import { createSessionBrowser } from "./browser.js";
import { analyzeDecisions, type Decision } from "./decisions.js";
import { analysisFile, localIndex } from "./local.js";
import type { Key } from "./ports.js";
import { replayDigest } from "./sync.js";
import {
  verifyDecision,
  type DecisionVerification,
  type VerificationLinks,
} from "./verification.js";

const digest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
type AnalysisOptions = {
  signal?: AbortSignal;
  correctionRevision?: number;
  links?: ReadonlyMap<string, VerificationLinks>;
};
type Evidence = {
  decisions: Decision[];
  verifications: DecisionVerification[];
};
// The digest detects damaged writes. Independently resolve every cached citation
// against the scoped replay, including the question within a multi-item call.
function grounded(log: ReplayV3, d: Decision) {
  const item = (s: EvidenceSpan) =>
    log.events.find(
      (e) => e.event === s.event && e.item === s.item && e.agent === null,
    );
  const observed = (s: EvidenceSpan, role: string) => {
    const hit = resolveExcerpt(log, s);
    return (
      s.agent === null && hit.role === role && hit.confidence === "observed"
    );
  };
  const q = item(d.proposal);
  if (
    !q ||
    !isDeepStrictEqual(d.key, log.key) ||
    d.id !== `d_${q.event}_${q.item}` ||
    !observed(d.proposal, "assistant") ||
    d.proposal.option !== null ||
    d.proposal.start !== 0 ||
    d.proposal.end !== q.text.length
  )
    return false;
  const question = q.kind === "question" ? q : null;
  if (
    d.callId !== (question?.callId ?? null) ||
    d.questionIndex !== (question?.index ?? null) ||
    d.options.length !== (question?.options.length ?? 0) ||
    !d.options.every((s, i) =>
      isDeepStrictEqual(s, {
        ...d.proposal,
        option: i,
        end: question?.options[i].length,
      }),
    )
  )
    return false;
  for (const response of d.responses) {
    const s = response.evidence;
    const row = item(s);
    if (
      !row ||
      !observed(s, "developer") ||
      s.option !== null ||
      s.start !== 0 ||
      s.end !== row.text.length ||
      row.order <= q.order
    )
      return false;
    if (
      response.status !== "statement" &&
      (!question ||
        row.kind !== "reply" ||
        row.callId !== question.callId ||
        row.index !== question.index ||
        row.question !== question.text)
    )
      return false;
  }
  return [d.action, d.rationale].every(
    (s) => s === null || observed(s, "developer"),
  );
}
function cached(
  bytes: string | undefined,
  provenance: unknown,
  log: ReplayV3,
  links: ReadonlyMap<string, VerificationLinks>,
): Evidence | undefined {
  if (!bytes) return;
  try {
    const entry = JSON.parse(bytes);
    if (
      digest(entry.provenance) === digest(provenance) &&
      entry.checksum === digest([provenance, entry.evidence])
    ) {
      const { decisions, verifications }: Evidence = entry.evidence;
      if (
        Array.isArray(decisions) &&
        decisions.length === verifications.length &&
        decisions.every(
          (d, i) =>
            grounded(log, d) &&
            isDeepStrictEqual(
              verifications[i],
              verifyDecision(
                log,
                d,
                links.get(d.id) ?? { hypotheses: [], risks: [], checks: [] },
              ),
            ),
        )
      )
        return { decisions, verifications };
    }
  } catch {
    // Truncated local artifacts are misses. Never return partial results.
  }
}

export async function analyzeSession(
  cache: string,
  root: string,
  key: Key,
  options: AnalysisOptions = {},
) {
  const { signal, correctionRevision = 0 } = options;
  signal?.throwIfAborted();
  if (!Number.isSafeInteger(correctionRevision) || correctionRevision < 0)
    throw Error("Invalid correction revision");
  const links = structuredClone(new Map(options.links));
  const browser = createSessionBrowser(cache, root);
  const read = await browser.inspect(key);
  if (!read.ok || !read.value.log) throw Error("Missing analysis evidence");
  const log = read.value.log;
  const { provider, id, revision } = log.key;
  const index = localIndex(cache, root);
  const sources = () =>
    index
      .checkpoints()
      .filter(
        ({ row }) =>
          row.provider === provider &&
          row.id === id &&
          row.revision === revision,
      )
      .map((f) => f.fingerprint)
      .sort();
  const provenance = {
    key: log.key,
    source: digest(sources()),
    replay: replayDigest(read.value),
    extractor: "decisions-v1",
    correctionRevision,
    links: digest([...links]),
  };
  function guard() {
    signal?.throwIfAborted();
    if (digest(sources()) !== provenance.source) throw Error("Stale analysis");
  }
  const file = analysisFile(cache, root, digest([provider, id]), guard);
  const existing = cached(file.read(), provenance, log, links);
  guard();
  if (existing) return { cache: "hit" as const, provenance, ...existing };
  const decisions = analyzeDecisions(log);
  const verifications = decisions.map((d) => {
    const given = links.get(d.id);
    links.delete(d.id);
    return verifyDecision(
      log,
      d,
      given ?? { hypotheses: [], risks: [], checks: [] },
    );
  });
  if (links.size) throw Error("Missing decision");
  const evidence = { decisions, verifications };
  await setImmediate();
  signal?.throwIfAborted();
  if (!(await browser.inspect(log.key)).ok) throw Error("Stale analysis");
  file.write(
    JSON.stringify({
      provenance,
      evidence,
      checksum: digest([provenance, evidence]),
    }),
  );
  return { cache: "miss" as const, provenance, ...evidence };
}
