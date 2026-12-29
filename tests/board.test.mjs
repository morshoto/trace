import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("reject missing board action, including an empty directory", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "trace-board-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  cpSync(".github/workflows", join(cwd, ".github/workflows"), {
    recursive: true,
  });
  const action = ".github/action/sync-project-status";
  mkdirSync(join(cwd, action), { recursive: true });
  const check = () =>
    execFileSync("sh", ["tests/bootstrap-ci.sh"], { cwd, stdio: "pipe" });
  mkdirSync(join(cwd, "tests"));
  cpSync("tests/bootstrap-ci.sh", join(cwd, "tests/bootstrap-ci.sh"));
  writeFileSync(
    join(cwd, ".github/workflows/pj-status.yml"),
    "steps:\n  - uses: ./" + action + "\n",
  );
  assert.throws(check, /sync-project-status/);
  writeFileSync(join(cwd, action, "action.yml"), "name: synthetic\n");
  check();
});
