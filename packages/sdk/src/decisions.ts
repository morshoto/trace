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
    offered.toLowerCase().endsWith(" " + accepted[1].toLowerCase() + ".")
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

export function analyzeDecisions(input: ReplayV3): Decision[] {
  const log = readReplay(input.key, input);
  const out: Decision[] = [];
  const answers = new Map(matchReplies(log).map((a) => [a.question, a]));
  const targets = new Map<string, Target | null>();
  const owners = new Map<Reply, { target: Target; answer: Answer }>();
  const grouped = new Set<string>();
  for (const [i, e] of log.events.entries()) {
    if (e.kind === "question" && observed(e)) {
      const answer = answers.get(e)!;
      const target = { decision: proposal(log.key, e), offered: e.text };
      target.decision.status = answer.status;
      const token = identity(e);
      targets.set(token, targets.has(token) ? null : target);
      if (answer.reply) owners.set(answer.reply, { target, answer });
    }
    if (log.events[i - 1]?.event === e.event) grouped.add(e.event);
  }
  let current: Target | undefined;
  for (const e of log.events) {
    if (e.kind === "progress" || e.kind === "tool") continue;
    if (e.kind === "question" && observed(e)) {
      const answer = answers.get(e)!;
      const decision =
        targets.get(identity(e))?.decision ?? proposal(log.key, e);
      decision.status = answer.status;
      out.push(decision);
      current = undefined;
    } else if (e.kind === "reply") {
      current = undefined;
      if (!observed(e) || e.role !== "developer") continue;
      const owner = owners.get(e);
      const target = owner?.target ?? targets.get(identity(e));
      if (!target || target.decision.proposal.event === e.event) continue;
      if (
        owner &&
        (owner.answer.status === "choice" ||
          owner.answer.status === "free-text")
      ) {
        record(target, e, owner.answer.status, owner.answer.selected);
        if (!grouped.has(e.event)) current = target;
      } else if (
        target.decision.status === "ambiguous" &&
        out.includes(target.decision)
      )
        record(target, e, "ambiguous", null);
    } else if (
      e.role === "assistant" &&
      observed(e) &&
      /^(?:I propose |I recommend |We should |提案します[。:]|提案：)/u.test(
        e.text,
      )
    ) {
      current = { decision: proposal(log.key, e), offered: e.text };
      out.push(current.decision);
    } else if (
      !(
        e.role === "developer" &&
        observed(e) &&
        current &&
        record(current, e, "statement", null)
      )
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
