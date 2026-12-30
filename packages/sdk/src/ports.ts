import type { Key } from "../../../contracts/v2/client.mjs";

export type { Key };
export type Provider = Key["provider"];
export type Diagnostic =
  | "missing"
  | "unreadable"
  | "unsafe"
  | "malformed"
  | "conflict"
  | "partial";
export type Report = (code: Diagnostic, provider?: Provider) => void;

export type Usage = { scope: "message" | "cumulative"; tokens: number };
export type ReplayDetail = {
  id: string;
  parentUuid?: string | null;
  tool?: { kind: "call" | "result"; callId: string };
  usage?: Usage;
};
export type ReplayEvent = {
  id: string;
  order: number;
  parent?: string;
  source: {
    segment: number;
    line: number;
    agent?: string;
    providerId?: string;
    block?: number;
  };
} & (
  | {
      kind: "message";
      speaker: "developer" | "assistant" | "context" | "unknown";
      text: string;
      usage?: Usage;
    }
  | { kind: "tool"; speaker: "tool"; callId: string; output: string }
  | {
      kind: "gap";
      reason: "partial" | "missing-parent" | "compacted" | "unknown";
    }
);
export type Session = Key & {
  version: 1;
  providerVersion: string | null;
  events: ReplayEvent[];
};
export type Activity = Key & {
  version: 2;
  startedAt: number | null;
  lastActivity: number | null;
  events: { id: string; time: number | null }[];
};
export interface Reader {
  readonly provider: Provider;
  read(raw: string):
    | {
        ok: true;
        session: Session;
        activity: Activity;
        details?: ReplayDetail[];
        title?: string;
        unresolvedBranch?: true;
        log?: import("./replay-v3.js").ReplayV3;
        warnings: Diagnostic[];
      }
    | { ok: false; error: Diagnostic };
}

export type SessionRow = Key &
  Pick<Activity, "startedAt" | "lastActivity"> & { count: number };
export interface SessionIndex {
  list(): SessionRow[];
  replace(rows: readonly SessionRow[]): void;
}

export function snapshot(rows: readonly SessionRow[]): SessionRow[] {
  const revisions = new Map<string, SessionRow>();
  const latest = new Map<string, SessionRow>();
  for (const {
    provider,
    id,
    revision,
    count,
    startedAt,
    lastActivity,
  } of rows) {
    const row = { provider, id, revision, count, startedAt, lastActivity };
    const identity = JSON.stringify([provider, id]);
    const key = JSON.stringify([provider, id, revision]);
    const previous = revisions.get(key);
    if (
      previous &&
      (previous.count !== count ||
        previous.startedAt !== startedAt ||
        previous.lastActivity !== lastActivity)
    )
      throw Error("conflict");
    revisions.set(key, row);
    if ((latest.get(identity)?.revision ?? 0) < revision)
      latest.set(identity, row);
  }
  return [...latest.values()].sort((a, b) => {
    const left = a.provider === b.provider ? a.id : a.provider;
    const right = a.provider === b.provider ? b.id : b.provider;
    return left < right ? -1 : left > right ? 1 : 0;
  });
}

export function memoryIndex(): SessionIndex {
  let current: SessionRow[] = [];
  return {
    list: () => current.map((row) => ({ ...row })),
    replace(rows) {
      current = snapshot(rows);
    },
  };
}
