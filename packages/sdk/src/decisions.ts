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
function classify(text: string, choice: boolean): State {
  if (choice && /^(Apply|Adopt|Accept|採用します|適用します)$/u.test(text))
    return "adoption";
  if (choice && /^(Defer|Postpone|保留します|延期します)$/u.test(text))
    return "deferral";
  if (
    /^(?:I accept the (?:proposed )?[\w -]+|I accept this proposal|この提案を採用します)[.。]?$/iu.test(
      text,
    ) &&
    !/\b(if|unless|not|but|never)\b/i.test(text)
  )
    return "adoption";
  if (
    /^(?:Instead, use [\w -]+|代わりに[^。！？]+を使います)[.。]?$/iu.test(
      text,
    ) &&
    !/\b(if|unless|not|but|never)\b/i.test(text)
  )
    return "revision";
  if (
    /^(?:Defer this(?: until the next release)?|今回は保留します)[.。]?$/iu.test(
      text,
    )
  )
    return "deferral";
  if (/^I ran the (?:suite|tests?) and saw (?:it|them) pass\.?$/i.test(text))
    return "verification";
  return "proposal";
}
function record(
  d: Decision,
  e: LogEvent,
  status: Response["status"],
  selected: number | null,
) {
  const evidence = span(d.key, e);
  d.responses.push({ evidence, status, selected });
  if (status === "ambiguous") return;
  const index = e.text.indexOf(" because ");
  const state = classify(
    index === -1 ? e.text : e.text.slice(0, index),
    status === "choice",
  );
  if (state === "proposal") return;
  d.state = state;
  d.action = evidence;
  d.rationale =
    index >= 0 && e.text.slice(index + 9).trim()
      ? { ...evidence, start: index + 9 }
      : null;
}

type Reply = Extract<LogEvent, { kind: "reply" }>;
function identity(e: Reply | Answer["question"]) {
  return JSON.stringify([
    e.callId,
    e.index,
    e.agent,
    e.text && ("question" in e ? e.question : e.text),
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
  const targets = new Map<string, Decision>();
  const owners = new Map<Reply, Decision>();
  let current: Decision | undefined;
  for (const e of log.events) {
    if (e.kind === "progress" || e.kind === "tool") continue;
    if (e.kind === "question" && observed(e)) {
      const a = answers.get(e)!;
      const d = proposal(log.key, e);
      d.status = a.status;
      out.push(d);
      targets.set(identity(e), d);
      if (a.reply) owners.set(a.reply, d);
      current = undefined;
    } else if (e.kind === "reply") {
      const d = owners.get(e) ?? targets.get(identity(e));
      current = undefined;
      if (
        !d ||
        !observed(e) ||
        e.role !== "developer" ||
        d.status === "pending"
      )
        continue;
      if (d.status === "ambiguous") record(d, e, "ambiguous", null);
      else if (owners.has(e)) {
        const answer = answers.get(
          log.events.find(
            (x) => x.event === d.proposal.event && x.item === d.proposal.item,
          ) as Answer["question"],
        )!;
        record(d, e, answer.status as "choice" | "free-text", answer.selected);
        current = d;
      }
    } else if (
      e.role === "assistant" &&
      observed(e) &&
      /^(?:I propose |I recommend |We should |提案します[。:]|提案：)/u.test(
        e.text,
      )
    ) {
      current = proposal(log.key, e);
      out.push(current);
    } else if (e.role === "developer" && observed(e) && current) {
      const state = classify(e.text.split(" because ")[0], false);
      if (
        state !== "proposal" &&
        (current.callId === null || state === "revision")
      ) {
        if (current.callId === null) current.status = "statement";
        record(current, e, "statement", null);
      } else current = undefined;
    } else current = undefined;
  }
  return out;
}
export function readDecisions(log: ReplayV3, input: unknown): Decision[] {
  const actual = analyzeDecisions(log);
  if (!isDeepStrictEqual(input, actual))
    throw Error("Invalid decision evidence");
  return actual;
}
