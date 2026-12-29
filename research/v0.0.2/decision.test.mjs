import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
const report = readFileSync(new URL("./decision.md", import.meta.url), "utf8");
const rows = report
  .split("\n")
  .filter((line) => line.startsWith("|"))
  .map((line) => line.split("|").map((cell) => cell.trim()));
for (const area of [
  "Codex",
  "Claude Code",
  "Evidence",
  "Team scoring",
  "External inference",
  "Evaluate",
]) {
  test(area + " has a decision, evidence and follow-up owner", () => {
    const row = rows.find((cols) => cols[1] === area);
    assert.ok(row);
    assert.match(row[2], /^(Go|Conditional go|No-go)$/);
    const source = {
      Codex: "codex",
      "Claude Code": "claude",
      Evidence: "scoring",
      "Team scoring": "scoring",
      "External inference": "scoring",
      Evaluate: "bridge",
    }[area];
    if (["codex", "claude"].includes(source)) {
      assert.match(
        row[3],
        /https:\/\/github.com\/morshoto\/trace\/blob\/[a-f0-9]{64}\/research\/v0.0.2\//,
      );
      assert.ok(row[3].includes("/" + source + ".md)"));
    } else {
      assert.ok(row[3].includes("](./" + source + ".md)"));
      assert.ok(
        readFileSync(new URL("./" + source + ".md", import.meta.url), "utf8")
          .length > 100,
      );
    }
    assert.ok(row[4]?.length > 10);
  });
}
for (const tier of ["Supported", "View-only", "Unsupported"]) {
  test(tier + " identifies inputs and reasons", () => {
    assert.ok(
      rows.some(
        (cols) =>
          cols[1] === tier && cols[2]?.length > 10 && cols[3]?.length > 10,
      ),
    );
  });
}
test("D1 receives actionable compatibility guidance", () => {
  const handoff = report.split("## D1")[1] ?? "";
  for (const concept of [
    "identity",
    "order",
    "unknown",
    "partial",
    "version",
    "usage",
    "parent",
  ]) {
    assert.ok(handoff.toLowerCase().includes(concept), concept);
  }
});

test("workspace CI runs all offline research cases", () => {
  const workflow = readFileSync(
    new URL("../../.github/workflows/ci.yml", import.meta.url),
    "utf8",
  );
  assert.ok(workflow.includes("run: node --test research/v0.0.2/*.test.mjs"));
});

test("sampled formats remain view-only pending attribution checks", () => {
  const tier = rows.find((cols) => cols[1] === "View-only");
  for (const version of ["0.169.1", "2.1.231"]) {
    assert.ok(tier[2].includes(version));
  }
  assert.doesNotMatch(report, /No personal transcript was accessed/i);
});
