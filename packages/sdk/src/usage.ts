import type { ProjectionInput } from "./projection.js";
import type { LogUsage } from "./replay-v3.js";
import { timestamp } from "./replay.js";

const fields = ["input", "cachedInput", "output", "total"] as const;
type Counts = Partial<Record<(typeof fields)[number], number>>;
function counter(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : undefined;
}
function counts(raw: Record<string, unknown>, claude: boolean): Counts {
  let input = counter(raw.input_tokens);
  const output = counter(raw.output_tokens);
  let cachedInput = counter(
    claude ? raw.cache_read_input_tokens : raw.cached_input_tokens,
  );
  if (claude && input !== undefined) {
    // Claude reports cache reads and writes outside the uncached input.
    const writes = counter(raw.cache_creation_input_tokens ?? 0);
    input =
      writes === undefined ||
      (raw.cache_read_input_tokens !== undefined && cachedInput === undefined)
        ? undefined
        : counter(input + writes + (cachedInput ?? 0));
  }
  if (input !== undefined && cachedInput !== undefined && cachedInput > input)
    cachedInput = undefined;
  const total =
    input !== undefined && output !== undefined
      ? counter(input + output)
      : counter(raw.total_tokens);
  return { input, cachedInput, output, total };
}

function bins(samples: LogUsage["samples"]): LogUsage["bins"] {
  const n = Math.min(samples.length, 20);
  return Array.from({ length: n }, (_, i) => {
    const start = Math.floor((i * samples.length) / n),
      end = Math.floor(((i + 1) * samples.length) / n);
    return {
      start,
      end,
      output: samples.slice(start, end).reduce((sum, s) => sum + s.output, 0),
    };
  });
}

type Stream = {
  current: Counts;
  previous?: { snapshot: boolean; delta: Counts; time: number | null };
  explicitTurn?: boolean;
  measured?: boolean;
};
function difference(
  stream: Stream,
  values: Counts,
  snapshot: boolean,
  time: number | null,
) {
  const { current, previous } = stream;
  // A record followed by its cumulative mirror is already in current.
  // In reverse order compare the delta, never the absolute running total.
  if (
    !snapshot &&
    previous?.snapshot &&
    previous.time === time &&
    fields.every((k) => values[k] === previous.delta[k])
  ) {
    stream.previous = undefined;
    return;
  }
  const reset =
    snapshot &&
    fields.some(
      (k) => values[k] !== undefined && values[k] < (current[k] ?? 0),
    );
  if (reset) stream.current = {};
  const delta: Counts = {};
  let changed = false;
  for (const k of fields) {
    const value = values[k];
    if (value === undefined) continue;
    const prior = stream.current[k];
    const change = snapshot ? value - (prior ?? 0) : value;
    if (!snapshot || prior === undefined || change !== 0) changed = true;
    delta[k] = change;
    stream.current[k] = (prior ?? 0) + change;
  }
  if (!changed) return;
  stream.previous = { delta, snapshot, time };
  return delta;
}

function safeModel(name: unknown) {
  return typeof name === "string" &&
    /^[a-zA-Z0-9_][a-zA-Z0-9_.+-]{0,95}$/.test(name)
    ? name
    : null;
}

export function usage(input: ProjectionInput): LogUsage | null {
  const claude = input.session.provider === "claude";
  const models: LogUsage["models"] = [],
    samples: LogUsage["samples"] = [];
  const totals: Counts = {};
  const streams = new Map<string, Stream>();
  let partial = false;
  for (const { raw: row, line, supported, child } of input.rows) {
    if (!row || !supported || child) continue;
    const body = claude ? row.message : row.payload;
    const type =
      row.type === "event_msg" || row.type === "response_item"
        ? body?.type
        : row.type;
    const event = claude ? row.uuid : "line" + line;
    const scope = row.agentId ?? body?.agentId ?? "";
    let stream = streams.get(scope);
    if (!stream) {
      stream = { current: {} };
      streams.set(scope, stream);
    }
    if (type === "session_meta") {
      stream.explicitTurn = false;
      stream.previous = undefined;
      continue;
    }
    const context = !claude && type === "turn_context";
    const assistant = claude
      ? row.type === "assistant"
      : type === "agent_message" ||
        (type === "message" && body?.role === "assistant");
    if (context || (assistant && !stream.explicitTurn)) {
      if (stream.measured === false) partial = true;
      stream.measured = false;
      stream.explicitTurn = context;
      stream.previous = undefined;
      models.push({ event, model: safeModel(body?.model) });
    }
    if (
      claude
        ? !assistant
        : !["token_count", "token_usage_record"].includes(type)
    )
      continue;
    const info = body?.info ?? body;
    const cumulative = claude ? undefined : info?.total_token_usage;
    const raw = claude
      ? body?.usage
      : (cumulative ??
        info?.last_token_usage ??
        body?.usage ??
        body?.token_usage ??
        body);
    if (!raw || typeof raw !== "object") continue;
    const time = timestamp(row.timestamp);
    const values = counts(raw, claude);
    if (fields.every((k) => values[k] === undefined)) continue;
    const delta = difference(stream, values, cumulative != null, time);
    if (!delta) continue;
    stream.measured = true;
    for (const k of fields) {
      const v = delta[k];
      if (v === undefined) partial = true;
      else totals[k] = (totals[k] ?? 0) + v;
    }
    if (delta.output !== undefined)
      samples.push({ event, time, output: delta.output });
  }
  if (!models.length && !Object.keys(totals).length) return null;
  for (const s of streams.values()) if (s.measured === false) partial = true;
  const { input: incoming, cachedInput, output, total } = totals;
  const comparable =
    incoming === undefined ||
    output === undefined ||
    incoming + output === total;
  return {
    input: incoming ?? null,
    cachedInput:
      incoming !== undefined &&
      cachedInput !== undefined &&
      cachedInput > incoming
        ? null
        : (cachedInput ?? null),
    output: output ?? null,
    total: comparable ? (total ?? null) : null,
    coverage: !Object.keys(totals).length
      ? "unknown"
      : partial
        ? "partial"
        : "complete",
    samples,
    bins: bins(samples),
    models,
  };
}
