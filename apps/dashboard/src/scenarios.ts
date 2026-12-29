import type { PrivateDetail } from "../../../contracts/v2/detail.mjs";
import type { Key } from "../../../contracts/v2/client.mjs";

export type Provider = Key["provider"];
type Selector = { provider: Provider; name: string };
export type Scenario = Selector &
  (
    | { rejected: true; capability: { tier: "unsupported"; reason: string } }
    | (PrivateDetail & {
        rejected: false;
        status: "unevaluated" | "complete" | "cancelled" | "error";
        lastSuccess: string | null;
        sharing: "private" | "draft" | "approved" | "revoked";
        generation: number;
      })
  );

export function selectCase(
  rows: readonly Scenario[],
  provider: Provider,
  name: string,
): Scenario {
  const matches = rows.filter(
    (row) => row.provider === provider && row.name === name,
  );
  if (matches.length !== 1) throw Error("Unknown or ambiguous sample");
  return structuredClone(matches[0]);
}
