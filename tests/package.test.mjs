import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";

test("the private archive installs offline without workspace modules", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-install-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const run = (cmd, args) =>
    execFileSync(cmd, args, {
      cwd: dir,
      stdio: "pipe",
      encoding: "utf8",
      env: {
        PATH: process.env.PATH,
        HOME: dir,
        npm_config_cache: join(dir, "cache"),
        npm_config_offline: "true",
      },
    });
  run(process.execPath, [resolve("scripts/package.mjs"), dir]);
  const archives = readdirSync(dir).filter((n) => n.endsWith(".tgz"));
  assert.equal(archives.length, 1);
  const before = readFileSync(join(dir, archives[0]));
  assert.throws(() =>
    run(process.execPath, [resolve("scripts/package.mjs"), dir]),
  );
  assert.deepEqual(readFileSync(join(dir, archives[0])), before);
  const files = run("tar", ["-tzf", archives[0]]).trim().split("\n");
  for (const name of [
    "LICENSE",
    "bin/trace-mentor.mjs",
    "apps/dashboard/dist/web/index.html",
    "apps/dashboard/dist/presentation/presentation.html",
    "apps/dashboard/dist/worker.js",
    "apps/dashboard/dist/launcher.js",
    "apps/dashboard/dist/export-file.js",
    "notices/react.txt",
    "notices/scheduler.txt",
    "notices/zod.txt",
    "notices/yaml.txt",
    "node_modules/playwright-core/NOTICE",
    "node_modules/@fontsource-variable/inter/LICENSE",
  ])
    assert.ok(files.includes("package/" + name), name);
  for (const file of files) {
    assert.match(file, /^package\//);
    assert.doesNotMatch(
      file,
      /\.\.\/|\/\.trace\/|\.env$|\.jsonl$|\.map$|\.test\.|\.stories\.|\.npmrc$|\.log$/,
    );
  }
  run("npm", [
    "install",
    "--offline",
    "--ignore-scripts",
    "--no-audit",
    "--no-fund",
    "./" + archives[0],
  ]);
  const base = join(dir, "node_modules", "trace-mentor");
  const pkg = JSON.parse(readFileSync(join(base, "package.json"), "utf8"));
  assert.equal(pkg.private, true);
  assert.equal(pkg.name, "trace-mentor");
  assert.equal(pkg.version, "0.0.11");
  assert.equal(pkg.license, "MIT");
  assert.equal(pkg.engines.node, process.versions.node);
  assert.doesNotMatch(JSON.stringify(pkg), /workspace:|file:/);
  const cli = join(dir, "node_modules", ".bin", "trace-mentor");
  assert.equal(run(cli, ["--version"]).trim(), pkg.name + " " + pkg.version);
  assert.match(run(cli, ["help"]), /dashboard/);
  run(process.execPath, [
    "--input-type=module",
    "-e",
    'await import("./node_modules/trace-mentor/apps/dashboard/dist/launcher.js");await import("./node_modules/trace-mentor/apps/dashboard/dist/export-file.js")',
  ]);
});

test("dashboard help advertises the regular browser launcher", () => {
  const help = execFileSync(
    process.execPath,
    ["apps/cli/dist/index.js", "help"],
    { encoding: "utf8" },
  );
  assert.match(help, /dashboard: .*--no-open.*--port/);
});
