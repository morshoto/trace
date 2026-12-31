import type { ProjectionInput } from "./projection.js";
import type { LogUsage } from "./replay-v3.js";
import { timestamp } from "./replay.js";

const fields = ["input", "cachedInput", "output", "total"] as const;
type Counts = Partial<Record<(typeof fields)[number], number>>;
function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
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

type Measurement = {
  channel: string;
  turn: string | undefined;
  time: number | null;
  delta: Counts;
};

// Pair at most one semantic record with its transport observation. A snapshot
// may provide just the total while its mirror supplies the breakdown.
function removeMirror(previous: Measurement | undefined, current: Measurement) {
  if (!previous || previous.channel === current.channel) return false;
  const scoped =
    previous.turn !== undefined || current.turn !== undefined
      ? previous.turn !== undefined && previous.turn === current.turn
      : previous.time === current.time;
  if (!scoped) return false;
  const common = fields.filter(
    (k) => previous.delta[k] !== undefined && current.delta[k] !== undefined,
  );
  if (
    !common.length ||
    common.some((k) => previous.delta[k] !== current.delta[k])
  )
    return false;
  for (const k of common) delete current.delta[k];
  return true;
}

function difference(previous: Counts, values: Counts) {
  const reset = fields.some(
    (k) => values[k] !== undefined && values[k] < (previous[k] ?? 0),
  );
  const delta: Counts = {};
  let changed = false;
  for (const k of fields) {
    const value = values[k];
    if (value === undefined) continue;
    const prior = reset ? undefined : previous[k];
    delta[k] = value - (prior ?? 0);
    if (prior === undefined || delta[k] !== 0) changed = true;
  }
  return { delta, reset, changed };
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
  const anchors = new Map<number, string>();
  if (claude)
    for (const e of input.session.events) {
      if (e.source.providerId && !anchors.has(e.source.line))
        anchors.set(e.source.line, e.id);
    }
  let previous: Measurement | undefined;
  let running: Counts = {};
  let explicitTurn = false,
    measured: boolean | undefined;
  let activeTurn: string | undefined;
  let partial = false;
  for (const { raw: row, line, supported, child, usageTarget } of input.rows) {
    if (!row || !supported || child) continue;
    const payload = claude ? row.message : row.payload;
    const body = object(payload) ? payload : undefined;
    const type =
      row.type === "event_msg" || row.type === "response_item"
        ? body?.type
        : row.type;
    const event = claude ? anchors.get(line) : "line" + line;
    if (!event) continue;
    if (type === "session_meta") {
      explicitTurn = false;
      activeTurn = undefined;
      previous = undefined;
      continue;
    }
    const turn = typeof body?.turn_id === "string" ? body.turn_id : undefined;
    const context = !claude && type === "turn_context";
    const assistant = claude
      ? row.type === "assistant"
      : type === "agent_message" ||
        (type === "message" && body?.role === "assistant");
    const telemetry =
      !claude && (type === "token_count" || type === "token_usage_record");
    if (
      context ||
      (assistant && !explicitTurn) ||
      (telemetry && turn && turn !== activeTurn)
    ) {
      if (measured === false) partial = true;
      measured = false;
      explicitTurn = context || !!turn;
      activeTurn = turn;
      previous = undefined;
      models.push({ event, model: safeModel(body?.model) });
    } else if (telemetry && turn && models.at(-1)?.model === null) {
      models[models.length - 1].model = safeModel(body?.model);
    }
    if (claude ? !assistant : !telemetry) continue;
    const info = object(body?.info) ? body.info : body;
    const cumulative = claude ? undefined : info?.total_token_usage;
    const raw = claude
      ? body?.usage
      : (cumulative ??
        info?.last_token_usage ??
        body?.usage ??
        body?.token_usage ??
        body);
    if (!object(raw)) continue;
    const time = timestamp(row.timestamp);
    const values = counts(raw, claude);
    if (fields.every((k) => values[k] === undefined)) continue;
    const measurement: Measurement = {
      time,
      turn,
      channel: claude
        ? "assistant"
        : type === "token_count"
          ? "token_count"
          : "token_usage_record",
      delta: values,
    };
    if (cumulative != null) {
      const snapshot = difference(running, values);
      if (snapshot.reset) running = {};
      for (const k of fields)
        if (values[k] !== undefined) running[k] = values[k];
      // A repeated snapshot is not a new observation. Keep the original
      // delta eligible for its single scoped mirror in either channel order.
      if (!snapshot.changed) continue;
      measurement.delta = snapshot.delta;
      previous = measurement;
    } else {
      previous = removeMirror(previous, measurement) ? undefined : measurement;
      for (const k of fields) {
        const value = measurement.delta[k];
        if (value !== undefined) running[k] = (running[k] ?? 0) + value;
      }
    }
    const { delta } = measurement;
    if (fields.every((k) => delta[k] === undefined)) continue;
    measured = true;
    for (const k of fields) {
      const v = delta[k];
      if (v === undefined) partial = true;
      else totals[k] = (totals[k] ?? 0) + v;
    }
    if (delta.output !== undefined)
      samples.push({
        event,
        // A native completion proves only the turn record's own usage.
        ...(usageTarget &&
        (type !== "token_usage_record" || raw === body?.usage)
          ? { target: usageTarget }
          : {}),
        time,
        output: delta.output,
      });
  }
  if (!models.length && !Object.keys(totals).length) return null;
  if (measured === false) partial = true;
  // A malformed counter must not make an otherwise valid replay unreadable.
  if (Object.values(totals).some((v) => !Number.isSafeInteger(v))) {
    return {
      input: null,
      cachedInput: null,
      output: null,
      total: null,
      coverage: "unknown",
      samples: [],
      bins: [],
      models,
    };
  }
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
