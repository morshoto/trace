import { privateDetail } from "../contracts/v2/detail.mjs";
import type { PrivateDetail } from "../contracts/v2/detail.mjs";

function dashboard(detail: PrivateDetail) {
  return detail.events.map((event) => {
    if (event.kind === "message") return event.text;
    if (event.kind === "gap") return event.reason;
    return event.callId;
  });
}

for (const provider of ["codex", "claude"] as const) {
  const key = { provider, id: "sample", revision: 1 };
  const result = privateDetail(key, {}, {});
  if (result.ok) dashboard(result.value);
  // @ts-expect-error the provider alone cannot select private evidence
  privateDetail({ provider }, {}, {});
}
