import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const entry = fileURLToPath(new URL("./dist/index.js", import.meta.url));
for (const [args, status, pattern] of [
  [[], 0, /trace-mentor.*sync.*sessions/s],
  [["--help"], 0, /Usage/],
  [["help"], 0, /Usage/],
  [["version"], 0, /^trace-mentor 0\.0\.4-dev\n$/],
  [["--version"], 0, /0\.0\.4-dev/],
  [["unknown"], 2, /Usage/],
  [["--help", "--private"], 2, /Usage/],
  [["sync", "--private"], 2, /Usage/],
  [["sync"], 2, /sync/],
  [["sessions"], 2, /sessions/],
]) {
  test("built entry " + JSON.stringify(args), (t) => {
    const cwd = mkdtempSync(join(tmpdir(), "trace-cli-"));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    const result = spawnSync(process.execPath, [entry, ...args], {
      cwd,
      env: { HOME: cwd },
      encoding: "utf8",
    });
    assert.equal(result.status, status);
    assert.equal(status ? result.stdout : result.stderr, "");
    assert.match(status ? result.stderr : result.stdout, pattern);
    assert.doesNotMatch(result.stderr, /--private/);
    assert.deepEqual(readdirSync(cwd), []);
  });
}
