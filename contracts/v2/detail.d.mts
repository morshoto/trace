import type { Key, Result } from "./client.mjs";

export type PrivateEvent = { id: string; time: number | null } & (
  | {
      kind: "message";
      speaker: "developer" | "assistant" | "context" | "unknown";
      text: string;
    }
  | { kind: "tool"; speaker: "tool"; callId: string; hasOutput: boolean }
  | {
      kind: "gap";
      speaker: null;
      reason: "unknown" | "partial" | "missing-parent" | "compacted";
    }
);
export type PrivateDetail = {
  key: Key;
  events: PrivateEvent[];
  evidence: { decision: string; event: string; proposal?: string }[];
  capability: {
    tier: "supported" | "view_only" | "unsupported";
    reason: string;
  };
};
export function privateDetail(
  key: Key,
  review: unknown,
  activity: unknown,
): Result<PrivateDetail>;
