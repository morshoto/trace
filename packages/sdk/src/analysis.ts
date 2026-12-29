import { isDeepStrictEqual } from "node:util";
import type { ReplayV3 } from "./replay-v3.js";
import { createHash } from "node:crypto";
import { setImmediate } from "node:timers/promises";
import { createSessionBrowser } from "./browser.js";
import {
  analyzeDecisions,
  cachedDecisionValidator,
  type Decision,
} from "./decisions.js";
import { analysisFile } from "./local.js";
import type { Key } from "./ports.js";
import { correctionStore } from "./corrections.js";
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
  includeExcluded?: boolean;
  links?: ReadonlyMap<string, VerificationLinks>;
};
type Evidence = {
  decisions: Decision[];
  verifications: DecisionVerification[];
};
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
      const grounded = cachedDecisionValidator(log);
      if (
        Array.isArray(decisions) &&
        decisions.length === verifications.length &&
        decisions.every(
          (d, i) =>
            grounded(d) &&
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
  const { provider, id } = log.key;
  const store = correctionStore(cache, root, read.value);
  const { overlay, source, replay, extractor } = store;
  if (
    overlay.revision &&
    options.correctionRevision !== undefined &&
    options.correctionRevision !== overlay.revision
  )
    throw Error("Stale correction revision");
  const provenance = {
    key: log.key,
    source,
    replay,
    extractor,
    correctionRevision: overlay.revision || correctionRevision,
    correctionScope: overlay.scope,
    links: digest([...links]),
  };
  function guard() {
    signal?.throwIfAborted();
    store.check();
  }
  function project(evidence: Evidence) {
    const edits = new Map(overlay.entries.map((e) => [e.decisionId, e]));
    const decisions: (Decision & { correctedRationale?: string })[] = [];
    const verifications: DecisionVerification[] = [];
    for (const [i, d] of evidence.decisions.entries()) {
      const change = edits.get(d.id);
      edits.delete(d.id);
      if (change?.excluded && !options.includeExcluded) continue;
      decisions.push(
        change?.text ? { ...d, correctedRationale: change.text } : d,
      );
      verifications.push(evidence.verifications[i]);
    }
    if (edits.size) throw Error("Missing correction target");
    return { decisions, verifications };
  }
  const file = analysisFile(cache, root, digest([provider, id]), guard);
  const existing = cached(file.read(), provenance, log, links);
  guard();
  if (existing)
    return { cache: "hit" as const, provenance, ...project(existing) };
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
  return { cache: "miss" as const, provenance, ...project(evidence) };
}
