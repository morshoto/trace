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
