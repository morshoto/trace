import type { Result } from "../../../contracts/v2/client.mjs";
import { type Provider, type Scenario, selectCase } from "./scenarios.js";

export type Sample = Extract<Scenario, { rejected: false }>;

// Selection handles belong to one harness instance. A new handle invalidates
// all prior reads, even if provider, scenario and revision repeat.
export function sampleClient(
  rows: readonly Scenario[],
  wait: () => Promise<void> = async () => {},
) {
  let active: symbol | undefined;
  let current: Scenario | undefined;
  return {
    select(provider: Provider, name: string) {
      active = undefined;
      current = selectCase(rows, provider, name);
      active = Symbol();
      return active;
    },
    async detail(handle: symbol): Promise<Result<Sample>> {
      await wait();
      if (handle !== active || !current) return { ok: false, error: "stale" };
      if (current.rejected) return { ok: false, error: "conflict" };
      return { ok: true, value: structuredClone(current) };
    },
  };
}
