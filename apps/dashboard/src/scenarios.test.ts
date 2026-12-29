import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { compileCases } from "../fixtures.mjs";
import { selectCase } from "./scenarios.js";

for (const provider of ["codex", "claude"] as const) {
  const input = readFileSync(`fixtures/synthetic/v2/${provider}.json`, "utf8");
  test(`${provider} inventory isolates repeated session keys`, () => {
    const rows = compileCases(provider, input);
    expect(rows.map((row) => row.name)).toEqual([
      "unevaluated",
      "private",
      "draft",
      "approved",
      "revoked",
      "cancelled",
      "failed",
      "view_only",
      "unknown_date",
      "rerun",
      "conflict",
    ]);
    expect(JSON.stringify(rows)).not.toMatch(
      /SENTINEL|rationale|source|receipt/,
    );
    expect(selectCase(rows, provider, "conflict")).toMatchObject({
      rejected: true,
    });
    const first = selectCase(rows, provider, "approved");
    const next = selectCase(rows, provider, "unknown_date");
    if (first.rejected || next.rejected) throw Error("expected samples");
    expect(first.key).toEqual(next.key);
    expect(first.sharing).toBe("approved");
    expect(next.sharing).toBe("private");
    expect(next.events.every((event) => event.time === null)).toBe(true);
    first.events.length = 0;
    expect(selectCase(rows, provider, "approved")).not.toEqual(first);
    expect(selectCase(rows, provider, "unevaluated")).toMatchObject({
      lastSuccess: null,
    });
    expect(() => selectCase(rows, provider, "missing")).toThrow();
    expect(() =>
      selectCase(rows, provider === "codex" ? "claude" : "codex", "private"),
    ).toThrow();
  });
  test(`${provider} rejects altered or foreign normalized bytes`, () => {
    for (const changed of [
      "{",
      "[]",
      input.replace("approved", "private"),
      input.replace("line2", "bad"),
      input.replace("1970", "bad") + " ",
    ])
      expect(() => compileCases(provider, changed)).toThrow();
    expect(() =>
      compileCases(provider === "codex" ? "claude" : "codex", input),
    ).toThrow();
  });
}
