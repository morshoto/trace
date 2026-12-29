import {
  analyzeSession,
  createSessionBrowser,
  validQuery,
  type SessionQuery,
} from "@trace-internal/sdk";

export async function query(
  command: string,
  cache: string,
  root: string,
  json: boolean,
  options: Record<string, string | boolean | undefined>,
) {
  const { provider, id, revision, limit, ...filters } = options;
  if (provider !== undefined && provider !== "codex" && provider !== "claude")
    return 2;
  if (
    command === "inspect" ||
    command === "analyze" ||
    command === "decisions"
  ) {
    if (
      !provider ||
      typeof id !== "string" ||
      !/^[a-zA-Z0-9_-]+$/.test(id) ||
      typeof revision !== "string" ||
      !/^\d+$/.test(revision) ||
      Number(revision) < 1 ||
      !Number.isSafeInteger(Number(revision)) ||
      limit !== undefined ||
      Object.keys(filters).length
    )
      return 2;
    if (command !== "inspect") {
      const analysis = await analyzeSession(cache, root, {
        provider,
        id,
        revision: Number(revision),
      });
      if (json) console.log(JSON.stringify(analysis));
      else {
        console.log(
          "Analysis",
          analysis.cache,
          analysis.provenance.extractor,
          analysis.decisions.length,
          "decisions",
        );
        console.log("DECISION\tSTATE\tSTATUS\tEVENT\tITEM");
        for (const d of analysis.decisions)
          console.log(
            [d.id, d.state, d.status, d.proposal.event, d.proposal.item].join(
              "\t",
            ),
          );
      }
      return 0;
    }
    const result = await createSessionBrowser(cache, root).inspect({
      provider,
      id,
      revision: Number(revision),
    });
    if (!result.ok) throw Error();
    const { session, activity } = result.value;
    if (json) console.log(JSON.stringify(result.value));
    else {
      console.log("ORDER\tEVENT\tUTC\tSPEAKER\tCONTENT");
      for (const e of session.events) {
        const source =
          e.kind === "gap"
            ? e.reason
            : e.kind === "tool"
              ? [e.callId, e.output]
              : e.text;
        const time = activity.events[e.order].time;
        console.log(
          [
            e.order,
            e.id,
            time === null ? "Unknown date" : new Date(time).toISOString(),
            e.kind === "gap" ? "gap" : e.speaker,
            JSON.stringify(source),
          ].join("\t"),
        );
      }
    }
    return 0;
  }
  if (
    id !== undefined ||
    revision !== undefined ||
    (limit !== undefined && !/^\d+$/.test(String(limit)))
  )
    return 2;
  const { hour, ...rest } = filters;
  if (hour !== undefined && !/^([0-9]|1[0-9]|2[0-3])$/.test(String(hour)))
    return 2;
  const q: SessionQuery = {
    ...rest,
    ...(hour !== undefined ? { hour: Number(hour) } : {}),
    provider,
    limit: Number(limit ?? 25),
  };
  if (!validQuery(q)) return 2;
  const result = await createSessionBrowser(cache, root).search(q);
  if (!result.ok) throw Error();
  if (json) console.log(JSON.stringify(result.value));
  else {
    printRows(result.value.items);
    if (result.value.cursor) console.log("Next cursor", result.value.cursor);
    if (result.value.partial) console.error("warning: partial");
  }
  return 0;
}

export function printRows(rows: import("@trace-internal/sdk").SessionRow[]) {
  console.log("PROVIDER\tSESSION\tREVISION\tEVENTS\tSTART UTC");
  for (const row of rows)
    console.log(
      [
        row.provider,
        row.id,
        row.revision,
        row.count,
        row.startedAt === null
          ? "Unknown date"
          : new Date(row.startedAt).toISOString(),
      ].join("\t"),
    );
}
