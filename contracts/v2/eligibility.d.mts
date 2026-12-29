import type { PrivateDetail } from "./detail.mjs";

export function capability(session: unknown): PrivateDetail["capability"];
export function evaluate(session: unknown, scorer: (session: unknown) => unknown): unknown;
