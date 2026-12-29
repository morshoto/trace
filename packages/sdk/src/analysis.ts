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
