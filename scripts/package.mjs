// Run after pnpm build. Package only into a caller-owned private directory.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  constants,
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

if (process.argv.length !== 3) throw Error("Expected an output directory");
const output = resolve(process.argv[2]);
process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const node = readFileSync(".node-version", "utf8").trim();
assert.equal(process.versions.node, node);
const stage = mkdtempSync(join(tmpdir(), "trace-pack-"));
const dashboard = createRequire(resolve("apps/dashboard/package.json"));
const pkgDir = (name, from = dashboard) =>
  dirname(from.resolve(name + "/package.json"));
const playwright = pkgDir("playwright");
const deps = {
  playwright,
  "playwright-core": pkgDir(
    "playwright-core",
    createRequire(join(playwright, "package.json")),
  ),
  "@fontsource-variable/inter": pkgDir("@fontsource-variable/inter"),
};
const manifest = {
  name: "trace-mentor",
  version: "0.1.0",
  description:
    "Review local coding sessions with offline rubrics and a private browser dashboard.",
  repository: { type: "git", url: "git+https://github.com/morshoto/trace.git" },
  publishConfig: { access: "public" },
  type: "module",
  license: "MIT",
  engines: { node },
  bin: { "trace-mentor": "bin/trace-mentor.mjs" },
  files: ["bin", "apps", "chunks", "notices", "LICENSE", "README.md"],
  dependencies: Object.fromEntries(
    Object.entries(deps).map(([name, dir]) => [
      name,
      JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).version,
    ]),
  ),
  bundledDependencies: Object.keys(deps),
};
try {
  writeFileSync(
    join(stage, "package.json"),
    JSON.stringify(manifest, null, 2) + "\n",
  );
  copyFileSync("docs/package.md", join(stage, "README.md"));
  copyFileSync("LICENSE", join(stage, "LICENSE"));
  mkdirSync(join(stage, "bin"));
  writeFileSync(
    join(stage, manifest.bin["trace-mentor"]),
    `#!/usr/bin/env node
if (process.versions.node !== "${node}") {
  console.error("trace-mentor requires Node ${node}");
  process.exitCode = 1;
} else {
  const { main } = await import("../apps/cli/dist/index.js");
  process.exitCode = await main(process.argv.slice(2));
}
`,
    { mode: 0o755 },
  );
  const sdk = resolve("packages/sdk/dist");
  const { metafile } = await build({
    metafile: true,
    plugins: [
      {
        name: "local-only",
        setup(builder) {
          builder.onResolve(
            { filter: /^\.\/codex-evaluator\.js$/ },
            ({ resolveDir }) => {
              if (resolveDir === sdk)
                return { path: join(sdk, "local-only.js") };
            },
          );
        },
      },
    ],
    absWorkingDir: process.cwd(),
    entryPoints: [
      "apps/cli/dist/index.js",
      ...["launcher", "worker", "export-file"].map(
        (name) => "apps/dashboard/dist/" + name + ".js",
      ),
    ],
    outbase: ".",
    outdir: stage,
    bundle: true,
    splitting: true,
    chunkNames: "chunks/[name]-[hash]",
    platform: "node",
    format: "esm",
    banner: {
      js: 'import { createRequire as requireFrom } from "node:module"; const require = requireFrom(import.meta.url);',
    },
    target: "node22",
    external: ["playwright"],
    minify: true,
    legalComments: "inline",
  });
  const inputs = Object.keys(metafile.inputs).map((path) => resolve(path));
  assert.ok(inputs.includes(join(sdk, "local-only.js")));
  assert.ok(!inputs.includes(join(sdk, "codex-evaluator.js")));
  for (const [page, html] of [
    ["web", "index.html"],
    ["presentation", "presentation.html"],
  ]) {
    const dir = "apps/dashboard/dist/" + page;
    const dest = join(stage, dir);
    mkdirSync(join(dest, "assets"), { recursive: true });
    copyFileSync(join(dir, html), join(dest, html));
    const entry = readFileSync(join(dir, html), "utf8");
    const assets = new Set(
      Array.from(
        entry.matchAll(/(?:src|href)="\.\/assets\/([\w.-]+\.(?:js|css))"/g),
        (match) => match[1],
      ),
    );
    assert.ok([...assets].some((file) => file.endsWith(".js")));
    for (const file of assets) {
      const path = join(dir, "assets", file);
      if (file.endsWith(".css")) {
        for (const match of readFileSync(path, "utf8").matchAll(
          /url\(\.\/([\w.-]+\.woff2)\)/g,
        ))
          assets.add(match[1]);
      }
      copyFileSync(path, join(dest, "assets", file));
    }
  }
  mkdirSync(join(stage, "notices"));
  const reactDom = pkgDir("react-dom");
  for (const [name, dir] of Object.entries({
    react: pkgDir("react"),
    "react-dom": reactDom,
    scheduler: pkgDir(
      "scheduler",
      createRequire(join(reactDom, "package.json")),
    ),
    zod: resolve("node_modules/zod"),
    yaml: resolve("packages/sdk/node_modules/yaml"),
  })) {
    copyFileSync(join(dir, "LICENSE"), join(stage, "notices", name + ".txt"));
  }
  for (const [name, dir] of Object.entries(deps)) {
    const dest = join(stage, "node_modules", name);
    if (name === "@fontsource-variable/inter") {
      mkdirSync(join(dest, "files"), { recursive: true });
      for (const file of [
        "LICENSE",
        "package.json",
        "files/inter-latin-wght-normal.woff2",
      ])
        copyFileSync(join(dir, file), join(dest, file));
    } else
      cpSync(dir, dest, {
        recursive: true,
        filter: (path) => basename(path) !== "node_modules",
      });
  }
  function pack(flags) {
    const [report] = JSON.parse(
      execFileSync(
        "npm",
        [
          "pack",
          "--ignore-scripts",
          "--offline",
          "--json",
          "--pack-destination",
          stage,
          ...flags,
        ],
        { cwd: stage, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
      ),
    );
    return report;
  }
  const dry = pack(["--dry-run"]);
  const actual = pack([]);
  assert.deepEqual(actual.files, dry.files);
  assert.equal(
    actual.filename,
    manifest.name + "-" + manifest.version + ".tgz",
  );
  copyFileSync(
    join(stage, actual.filename),
    join(output, actual.filename),
    constants.COPYFILE_EXCL,
  );
  console.log(
    JSON.stringify({
      name: actual.filename,
      files: actual.files.length,
      bytes: actual.size,
    }),
  );
} finally {
  rmSync(stage, { recursive: true, force: true });
}
