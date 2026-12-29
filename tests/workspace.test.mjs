import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

test("workspace packages stay private", () => {
  for (const dir of [".", "apps/cli", "apps/dashboard", "packages/sdk"]) {
    assert.equal(
      JSON.parse(readFileSync(`${dir}/package.json`)).private,
      true,
      dir,
    );
  }
});

for (const app of ["cli", "dashboard"]) {
  test(`${app} resolves the built SDK`, async () => {
    const entry = await import(`../apps/${app}/dist/index.js`);
    assert.equal(entry.project, "Trace");
  });
}

test("dashboard bundles local browser assets", () => {
  const base = "apps/dashboard/dist/web/";
  const html = readFileSync(base + "index.html", "utf8");
  assert.match(html, /id="root"/);
  assert.doesNotMatch(html, /https?:|\/\//);
  const script = html.match(/src="(\.\/assets\/[^"]+\.js)"/);
  assert.ok(script);
  const bundle = readFileSync(base + script[1], "utf8");
  assert.match(bundle, /Synthetic/);
  assert.doesNotMatch(bundle, /node:fs|__vite-browser-external|\.jsonl/);
});

test("the shipped dashboard omits catalog and test modules", () => {
  const root = "apps/dashboard/dist/";
  for (const file of readdirSync(root, { recursive: true })) {
    if (file.startsWith("qa/")) continue;
    assert.doesNotMatch(file, /\.(?:stories|test)\.|storybook/i);
    if (!file.endsWith(".js")) continue;
    const source = readFileSync(root + file, "utf8");
    assert.doesNotMatch(
      source,
      /@storybook\/|storybook\/test|@testing-library\/|Pages\/NotFound|概要に戻って、セッションの一覧/,
    );
  }
});

test("all workspace and CI runtimes follow the exact Node pin", () => {
  const read = (p) => readFileSync(p, "utf8");
  const pin = read(".node-version").trim();
  assert.equal(pin, process.versions.node);
  for (const dir of [".", "apps/cli", "apps/dashboard", "packages/sdk"]) {
    assert.equal(
      JSON.parse(read(dir + "/package.json")).engines?.node,
      pin,
      dir,
    );
  }
  assert.equal(read(".nvmrc").trim(), pin);
  assert.match(read("pnpm-workspace.yaml"), /^engineStrict: true$/m);
  for (const file of ["ci", "browser"]) {
    const workflow = read(".github/workflows/" + file + ".yml");
    const count = workflow.match(/uses: actions\/setup-node@/g)?.length ?? 0;
    assert.ok(count > 0);
    assert.equal(
      workflow.match(/^ +node-version-file: \.node-version$/gm)?.length,
      count,
      file,
    );
  }
});

test("pnpm rejects incompatible engines from root and dashboard", async (t) => {
  const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = await import(
    "node:fs"
  );
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { spawnSync } = await import("node:child_process");
  const dir = mkdtempSync(join(tmpdir(), "trace-pin-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(
    join(dir, "pnpm-workspace.yaml"),
    readFileSync("pnpm-workspace.yaml"),
  );
  for (const folder of [".", "apps/dashboard"]) {
    const cwd = join(dir, folder);
    mkdirSync(cwd, { recursive: true });
    const pkg = JSON.parse(readFileSync(folder + "/package.json", "utf8"));
    writeFileSync(
      join(cwd, "package.json"),
      JSON.stringify({
        name: pkg.name,
        packageManager: JSON.parse(readFileSync("package.json", "utf8"))
          .packageManager,
        private: true,
        engines: pkg.engines && { node: "20.0.0" },
        scripts: { probe: "node --version" },
      }),
    );
    const r = spawnSync("pnpm", ["run", "probe"], {
      cwd,
      encoding: "utf8",
      timeout: 10000,
    });
    assert.equal(r.status, 1, folder);
    assert.match(r.stdout + r.stderr, /ERR_PNPM_UNSUPPORTED_ENGINE/);
    assert.match(r.stdout + r.stderr, /20\.0\.0/);
  }
});
import "./ledger.mjs";
import "./facets.mjs";
