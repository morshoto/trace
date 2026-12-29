export type Key = {
  provider: "codex" | "claude";
  id: string;
  revision: number;
};
type Scope = { key: Key };
type Consent = Scope & { generation: number };
type Requests = {
  list: { cursor?: "snapshot2" };
  sync: Record<never, never>;
  detail: Scope;
  review: Scope;
  evaluate: Scope & { job: string };
  cancel: Scope & { job: string };
  growth: Record<never, never>;
  preview: Consent & { question?: string };
  approve: Consent;
  revoke: Consent;
  export: Consent;
};
type Items = { topic: string; question: string }[];
type Point = Key & {
  run: string;
  time: number;
  total: number;
  lastActivity: number | null;
};
type Results = {
  list: { items: Key[]; cursor: "snapshot2" | null };
  sync: { count: number };
  detail: Scope & {
    activity: Key & {
      version: 2;
      startedAt: number | null;
      lastActivity: number | null;
      events: { id: string; time: number | null }[];
    };
    capability: {
      tier: "supported" | "view_only" | "unsupported";
      reason: string;
    };
    progress: "running" | "complete" | "cancelled" | "error";
    lastSuccess: string | null;
    generation: number;
    sharing: "private" | "draft" | "approved" | "revoked";
  };
  review: { decisions: string[] };
  evaluate: { job: string };
  cancel: { job: string };
  growth: { series: string; dated: Point[]; undated: Point[] }[];
  preview: { generation: number; items: Items };
  approve: { generation: number };
  revoke: { generation: number };
  export: { version: 1; items: Items };
};
export type Result<T> =
  | { ok: true; value: T }
  | {
      ok: false;
      error: "invalid" | "conflict" | "missing" | "denied" | "stale" | "failed";
    };
export type Client = <K extends keyof Requests>(
  request: { op: K } & Requests[K],
) => Promise<Result<Results[K]>>;
export function createClient(wait?: () => Promise<void>): Client;
