import { isDeepStrictEqual } from "node:util";
import {
  matchReplies,
  readReplay,
  type Answer,
  type EvidenceSpan,
  type LogEvent,
  type ReplayV3,
} from "./replay-v3.js";
import type { Key } from "./ports.js";

type State = "proposal" | "adoption" | "revision" | "deferral" | "verification";
type Response = {
  evidence: EvidenceSpan;
  status: Exclude<Answer["status"], "pending"> | "statement";
  selected: number | null;
};
export type Decision = {
  key: Key;
  id: string;
  proposal: EvidenceSpan;
  options: EvidenceSpan[];
  callId: string | null;
  questionIndex: number | null;
  status: Answer["status"] | "statement";
  responses: Response[];
  state: State;
  action: EvidenceSpan | null;
  rationale: EvidenceSpan | null;
};

function span(
  key: Key,
  e: LogEvent,
  option: number | null = null,
): EvidenceSpan {
  const value =
    option !== null && e.kind === "question" ? e.options[option] : e.text;
  if (!value.trim() || /\p{Surrogate}/u.test(value))
    throw Error("Invalid decision evidence");
  return {
    version: 3,
    ...key,
    event: e.event,
    agent: e.agent,
    item: e.item,
    option,
    start: 0,
    end: value.length,
  };
}
function proposal(key: Key, e: LogEvent): Decision {
  const question = e.kind === "question" ? e : null;
  return {
    key,
    id: `d_${e.event}_${e.item}`,
    proposal: span(key, e),
    options: question?.options.map((_, i) => span(key, e, i)) ?? [],
    callId: question?.callId ?? null,
    questionIndex: question?.index ?? null,
    status: "pending",
    responses: [],
    state: "proposal",
    action: null,
    rationale: null,
  };
}
// Restrict inference to direct, standalone statements. Never recover an
// affirmative substring from a quotation, a conditional or a denial.
function classify(text: string, offered: string, choice: boolean): State {
  if (choice && /^(Apply|Adopt|Accept|採用します|適用します)$/u.test(text))
    return "adoption";
  if (choice && /^(Defer|Postpone|保留します|延期します)$/u.test(text))
    return "deferral";
  if (choice) return "proposal";
  if (
    /\b(if|unless|not|but|never|maybe|would|might|assuming)\b|[?？\n]/iu.test(
      text,
    )
  )
    return "proposal";
  if (/^(I accept this proposal|この提案を採用します)[.。]?$/iu.test(text))
    return "adoption";
  const accepted = /^I accept the proposed ([\w -]+)\.?$/i.exec(text);
  if (
    accepted &&
    offered.toLowerCase().endsWith(` ${accepted[1].toLowerCase()}.`)
  )
    return "adoption";
  if (
    /^(Instead, use [\w -]+|代わりに[^。！？]+を使います)[.。]?$/iu.test(text)
  )
    return "revision";
  if (
    /^(Defer this(?: until the next release)?|今回は保留します)[.。]?$/iu.test(
      text,
    )
  )
    return "deferral";
  if (/^I ran the (?:suite|tests?) and saw (?:it|them) pass\.?$/i.test(text))
    return "verification";
  return "proposal";
}
type Target = { decision: Decision; offered: string };
function record(
  { decision: d, offered }: Target,
  e: LogEvent,
  status: Response["status"],
  selected: number | null,
) {
  const evidence = span(d.key, e);
  // A selected label is assistant wording, even if it contains a reason.
  const index = status === "choice" ? -1 : e.text.indexOf(" because ");
  const reason = index === -1 ? null : e.text.slice(index + 9);
  const direct =
    reason === null ||
    (/^[\p{L}\p{N} -]+\.?$/u.test(reason) &&
      !/\b(if|unless|maybe|would|might|but)\b/i.test(reason));
  const state =
    status === "ambiguous" || !direct
      ? "proposal"
      : classify(
          index === -1 ? e.text : e.text.slice(0, index),
          offered,
          status === "choice",
        );
  if (status === "statement") {
    if (state === "proposal" || (d.responses.length && state !== "revision"))
      return false;
    if (d.callId === null) d.status = "statement";
  }
  d.responses.push({ evidence, status, selected });
  if (state !== "proposal") {
    d.state = state;
    d.action = evidence;
    d.rationale = reason === null ? null : { ...evidence, start: index + 9 };
  }
  return true;
}

type Reply = Extract<LogEvent, { kind: "reply" }>;
function identity(e: Reply | Answer["question"]) {
  return JSON.stringify([
    e.callId,
    e.index,
    e.agent,
    "question" in e ? e.question : e.text,
  ]);
}
function observed(e: LogEvent) {
  return (
    e.agent === null && e.confidence === "observed" && e.text.trim() !== ""
  );
}

// Validate only the cited rows on a cache hit. Discovery and linking stay in
// analyzeDecisions, while both paths use the same answer and action rules.
export function cachedDecisionValidator(log: ReplayV3) {
  const answers = new Map(matchReplies(log).map((a) => [a.question, a]));
  const items = new Map(log.events.map((e) => [`${e.event}:${e.item}`, e]));
  const item = (s: EvidenceSpan) => items.get(`${s.event}:${s.item}`);
  return (cached: Decision) => {
    const q = item(cached.proposal);
    if (!q || q.role !== "assistant" || !observed(q)) return false;
    const answer = q.kind === "question" ? answers.get(q) : undefined;
    const decision = proposal(log.key, q);
    const target = { decision, offered: q.text };
    if (answer) decision.status = answer.status;
    let last = q;
    for (const r of cached.responses) {
      const e = item(r.evidence);
      if (
        !e ||
        !observed(e) ||
        e.role !== "developer" ||
        e.order <= q.order ||
        e.order < last.order ||
        (e.order === last.order && e.item <= last.item)
      )
        return false;
      last = e;
      if (e.kind === "reply") {
        if (
          !answer ||
          identity(e) !== identity(answer.question) ||
          answer.status === "pending" ||
          (answer.status !== "ambiguous" && e !== answer.reply)
        )
          return false;
        record(target, e, answer.status, answer.selected);
      } else {
        if (
          answer &&
          (!answer.reply ||
            !decision.responses.length ||
            answer.status === "ambiguous")
        )
          return false;
        if (!record(target, e, "statement", null)) return false;
      }
    }
    if (answer?.reply && !decision.responses.length) return false;
    return isDeepStrictEqual(decision, cached);
  };
}

export function analyzeDecisions(input: ReplayV3): Decision[] {
  const log = readReplay(input.key, input);
  const out: Decision[] = [];
  const answers = matchReplies(log);
  const targets = new Map<string, { target: Target; answer: Answer } | null>();
  const questions = new Map<Answer["question"], Target>();
  for (const answer of answers) {
    const q = answer.question;
    if (!observed(q)) continue;
    const target = { decision: proposal(log.key, q), offered: q.text };
    target.decision.status = answer.status;
    questions.set(q, target);
    const token = identity(q);
    // Multiple identical requests cannot share one attributable reply.
    targets.set(token, targets.has(token) ? null : { target, answer });
  }

  // Statements may follow one open proposal, never a guessed alternative.
  // null means competing proposals, undefined means no open proposal.
  let current: Target | null | undefined;
  for (const [i, e] of log.events.entries()) {
    if (e.kind === "progress" || e.kind === "tool") continue;
    if (e.kind === "question") {
      const target = questions.get(e);
      if (target) out.push(target.decision);
      current = undefined;
      continue;
    }
    if (e.kind === "reply") {
      current = undefined;
      const link = targets.get(identity(e));
      if (
        !link ||
        !observed(e) ||
        e.role !== "developer" ||
        link.answer.question.order >= e.order
      )
        continue;
      const { answer, target } = link;
      if (answer.status === "ambiguous") {
        record(target, e, "ambiguous", null);
      } else if (answer.reply === e && answer.status !== "pending") {
        record(target, e, answer.status, answer.selected);
        if (
          log.events[i - 1]?.event !== e.event &&
          log.events[i + 1]?.event !== e.event
        )
          current = target;
      }
      continue;
    }
    if (
      e.role === "assistant" &&
      observed(e) &&
      /^(?:I propose |I recommend |We should |提案します[。:]|提案：)/u.test(
        e.text,
      )
    ) {
      const decision = proposal(log.key, e);
      out.push(decision);
      current =
        current === undefined || current?.decision.responses.length
          ? { decision, offered: e.text }
          : null;
      continue;
    }
    if (
      !current ||
      e.role !== "developer" ||
      !observed(e) ||
      !record(current, e, "statement", null)
    )
      current = undefined;
  }
  return out;
}

export function readDecisions(log: ReplayV3, input: unknown): Decision[] {
  const actual = analyzeDecisions(log);
  if (!isDeepStrictEqual(input, actual))
    throw Error("Invalid decision evidence");
  return actual;
}
