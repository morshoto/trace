import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { compileCases } from "../fixtures.mjs";
import { Panel } from "./checkpoint.js";

for (const provider of ["codex", "claude"] as const) {
  const rows = compileCases(
    provider,
    readFileSync(`fixtures/synthetic/v2/${provider}.json`, "utf8"),
  );
  for (const row of rows) {
    test(`private rendering ${provider} / ${row.name}`, () => {
      const html = renderToStaticMarkup(
        createElement(Panel, { state: row.rejected ? "conflict" : row }),
      );
      expect(html).not.toMatch(/SENTINEL|rationale|receipt|Recorded step/);
      if (row.rejected) {
        expect(html).toContain("Unsupported");
        return;
      }
      for (const value of [
        row.key.id,
        row.status,
        row.sharing,
        row.capability.reason,
        ...row.events.flatMap((e) => [
          e.id,
          e.speaker ?? "Unknown",
          e.time === null ? "Unknown date" : new Date(e.time).toISOString(),
        ]),
      ])
        expect(html).toContain(value);
      if (row.lastSuccess) expect(html).toContain(row.lastSuccess);
      else expect(html).toContain("No completed evaluation");
    });
  }
}
test.each([
  "loading",
  "empty",
  "failed",
] as const)("announce %s without private residue", (state) => {
  const html = renderToStaticMarkup(createElement(Panel, { state }));
  expect(html).toContain('role="status"');
  expect(html).not.toMatch(/normal|approved/);
});
