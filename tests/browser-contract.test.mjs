import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
for (const document of ["PRD", "TRD"]) {
  test(document + " records the browser privacy boundary", () => {
    const text = readFileSync(
      new URL("../docs/" + document + ".md", import.meta.url),
      "utf8",
    );
    for (const phrase of [
      "127.0.0.1",
      "launch link",
      "Ctrl+C",
      "separate origin",
    ])
      assert.ok(text.includes(phrase), phrase);
  });
}
test("both startup paths and privacy limits are discoverable", () => {
  const read = (name) =>
    readFileSync(new URL("../" + name, import.meta.url), "utf8");
  for (const name of ["README.md", "apps/dashboard/README.md"]) {
    assert.ok(read(name).includes("pnpm dev:demo"));
    assert.ok(read(name).includes("pnpm dev"));
  }
  for (const name of ["apps/cli/README.md", "docs/candidate.md"]) {
    for (const phrase of [
      "--no-open",
      "--port",
      "private launch link",
      "Ctrl+C",
    ])
      assert.ok(read(name).includes(phrase), phrase);
  }
});
