import assert from "node:assert/strict";
import test from "node:test";
import { measure } from "./evaluation-timing.mjs";

for (const path of ["fresh", "reuse", "cache", "weights"])
  test(`production dashboard redraws after ${path}`, async () => {
    const trial = await measure(path);
    assert.equal(trial.mode, path);
    assert.equal(trial.path, path);
    assert.ok(Number.isFinite(trial.ms) && trial.ms > 0);
  });
