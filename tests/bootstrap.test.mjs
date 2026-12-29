import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdtempSync,
  rmSync,
  appendFileSync,
  mkdirSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

function copy(t) {
  const cwd = mkdtempSync(join(tmpdir(), "trace-bootstrap-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  cpSync(".github/workflows", join(cwd, ".github/workflows"), {
    recursive: true,
  });
  const check = () =>
    spawnSync("sh", [join(process.cwd(), "tests/bootstrap-ci.sh")], {
      cwd,
      encoding: "utf8",
    });
  return { cwd, check };
}
test("bootstrap requires active workflows and runs quietly", (t) => {
  const { cwd, check } = copy(t);
  const clean = check();
  assert.equal(clean.status, 0);
  assert.equal(clean.stderr, "");
  rmSync(join(cwd, ".github/workflows/security.yml"));
  assert.equal(check().status, 1);
});
test("a referenced local action needs a manifest", (t) => {
  const { cwd, check } = copy(t);
  const action = ".github/action/example";
  appendFileSync(
    join(cwd, ".github/workflows/ci.yml"),
    "      - uses: ./" + action + "\n",
  );
  mkdirSync(join(cwd, action), { recursive: true });
  assert.equal(check().status, 1);
  writeFileSync(join(cwd, action, "action.yml"), "name: synthetic\n");
  assert.equal(check().status, 0);
});

for (const value of [
  '"./.github/action/missing"',
  "'./.github/action/missing'",
  "  ./.github/action/missing",
]) {
  test("reject a missing action with syntax " + value, (t) => {
    const { cwd, check } = copy(t);
    appendFileSync(
      join(cwd, ".github/workflows/ci.yml"),
      "      - uses: " + value + "\n",
    );
    assert.equal(check().status, 1);
  });
}
