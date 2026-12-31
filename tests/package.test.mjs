import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";

test("the public local-only archive installs offline without workspace modules", (t) => {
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
    "README.md",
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
  assert.equal(pkg.private, undefined);
  assert.equal(pkg.publishConfig.access, "public");
  assert.deepEqual(pkg.bin, { "trace-mentor": "bin/trace-mentor.mjs" });
  assert.deepEqual(
    Object.keys(pkg.dependencies).sort(),
    [...pkg.bundledDependencies].sort(),
  );
  for (const version of Object.values(pkg.dependencies))
    assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.equal(pkg.name, "trace-mentor");
  assert.equal(pkg.version, "0.1.0");
  assert.equal(pkg.license, "MIT");
  assert.equal(pkg.engines.node, process.versions.node);
  assert.doesNotMatch(JSON.stringify(pkg), /workspace:|file:/);
  const cli = join(dir, "node_modules", ".bin", "trace-mentor");
  assert.equal(run(cli, ["--version"]).trim(), pkg.name + " " + pkg.version);
  assert.match(run(cli, ["help"]), /dashboard/);
  assert.doesNotMatch(run(cli, ["help"]), /--confirm|local-rubric-v1\|codex/);
  for (const file of files) {
    if (/^package\/(apps|chunks)\/.*\.js$/.test(file))
      // Historical records still validate their literal destination URL.
      assert.ok(
        !/TRACE_CODEX_API_KEY|TRACE_CODEX_MODEL|trace_scores/.test(
          readFileSync(join(base, file.slice(8)), "utf8"),
        ),
        file,
      );
  }
  const root = join(dir, "input"),
    cache = join(dir, ".trace");
  mkdirSync(root);
  copyFileSync(
    "fixtures/synthetic/v1/codex-normal.jsonl",
    join(root, "codex-normal.jsonl"),
  );
  const flags = ["--root", root, "--cache", cache];
  run(cli, ["sync", ...flags]);
  const selected = [
    ...flags,
    "--provider",
    "codex",
    "--id",
    "codex-normal",
    "--revision",
    "1",
    "--json",
  ];
  const guard = join(dir, "guard.mjs");
  writeFileSync(
    guard,
    `
    import child from "node:child_process";
    import net from "node:net";
    import {syncBuiltinESMExports} from "node:module";
    import {appendFileSync} from "node:fs";
    function forbid() {
      appendFileSync("violation", "blocked");
      throw Error("Unexpected credential, outbound or process access");
    }
    globalThis.fetch = net.Socket.prototype.connect = forbid;
    for (const k of ["spawn","spawnSync","exec","execSync","execFile","execFileSync","fork"]) child[k]=forbid;
    syncBuiltinESMExports();
    Object.assign(process.env, {TRACE_CODEX_POLICY:"allow",TRACE_CODEX_MODEL:"gpt-5-codex",TRACE_CODEX_API_KEY:"SYNTHETIC"});
    process.env = new Proxy(process.env, {get(target, key) {
      if (key === "TRACE_CODEX_API_KEY") forbid();
      return target[key];
    }});
  `,
  );
  const guarded = (...args) =>
    run(process.execPath, [
      "--import",
      guard,
      join(base, pkg.bin[pkg.name]),
      "evaluate",
      ...selected,
      ...args,
    ]);
  for (const evaluator of ["codex", "codex-cli", "custom"]) {
    for (const option of ["--preview", "--confirm"])
      assert.throws(
        () => guarded("--evaluator", evaluator, option),
        (e) => e.status !== 0 && /local-rubric-v1/.test(e.stderr) && !e.stdout,
      );
  }
  const local = JSON.parse(
    guarded(
      "--evaluator",
      "local-rubric-v1",
      "--profile",
      resolve("fixtures/synthetic/profiles/team.yaml"),
    ),
  );
  assert.equal(local.scores.profileId, "garden");
  writeFileSync(
    join(dir, "worker-check.mjs"),
    `
    import assert from "node:assert/strict";
    import {startWorker} from "./node_modules/trace-mentor/apps/dashboard/dist/launcher.js";
    const worker = await startWorker(process.argv[2],process.argv[3]);
    const evaluate = action => worker.request({op:"evaluation",key:{provider:"codex",id:"codex-normal",revision:1},action});
    try {
      const view = await evaluate({type:"open"});
      assert.equal(view.value.codex, false);
      const action = {type:"preview",evaluator:"codex",slot:"default",job:crypto.randomUUID()};
      assert.deepEqual(await evaluate(action),{ok:false,error:"denied"});
      assert.deepEqual(await evaluate({...action,type:"run",expected:view.value.choices[0].expected}),{ok:false,error:"denied"});
    } finally {await worker.close();}
  `,
  );
  run(process.execPath, ["--import", guard, "worker-check.mjs", cache, root]);
  assert.ok(!readdirSync(dir).includes("violation"));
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
