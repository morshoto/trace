import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createServer } from "vite";

const directory = fileURLToPath(new URL(".", import.meta.url));
const repo = resolve(directory, "../..");
const args = process.argv.slice(2);
if (args[0] === "--") args.shift();
const { values } = parseArgs({
  args,
  options: {
    codex: { type: "boolean" },
    root: { type: "string" },
    cache: { type: "string" },
    profile: { type: "string" },
    "no-open": { type: "boolean" },
    port: { type: "string", default: "5173" },
  },
});
const port = Number(values.port);
if (
  !/^\d+$/.test(values.port) ||
  port > 65535 ||
  (values.codex
    ? values.root !== undefined
    : !!values.root !== !!values.cache) ||
  values.root === "" ||
  values.cache === ""
)
  throw Error(
    "Use --codex [--cache DIR] or --root DIR --cache DIR and a valid --port.",
  );
const input = values.codex
  ? resolve(process.env.CODEX_HOME || join(homedir(), ".codex"), "sessions")
  : values.root && resolve(values.root);
const store = values.cache
  ? resolve(values.cache)
  : input &&
    join(
      homedir(),
      ".trace-codex-" +
        createHash("sha256").update(input).digest("hex").slice(0, 16),
    );
const profile = values.profile && resolve(values.profile);
process.chdir(directory);
// Never expose evaluator configuration to the development server.
for (const key of Object.keys(process.env))
  if (/^TRACE_CODEX_/i.test(key)) delete process.env[key];
const tsc = join(repo, "node_modules/typescript/bin/tsc");
for (const project of ["../../packages/sdk", "."])
  execFileSync(process.execPath, [tsc, "-p", project], { stdio: "inherit" });
const { build } = await import("vite");
await build({
  configFile: join(directory, "presentation.config.mjs"),
  envFile: false,
  base: "./",
  logLevel: "error",
  build: { outDir: "dist/presentation" },
});
const { syncSessions } = await import("@trace-internal/sdk");
const { serveDashboard } = await import("./dist/server.js");
const { openBrowser } = await import("./dist/open-browser.js");
const temp = input ? undefined : mkdtempSync(join(tmpdir(), "trace-dev-"));
try {
  const root = input ?? join(temp, "input"),
    cache = store ?? join(temp, ".trace");
  if (temp) {
    mkdirSync(root);
    copyFileSync(
      join(repo, "fixtures/synthetic/v3/codex-log.jsonl"),
      join(root, "codex-log.jsonl"),
    );
    for (const provider of ["codex", "claude"]) {
      const name = provider + "-normal.jsonl";
      copyFileSync(join(repo, "fixtures/synthetic/v1", name), join(root, name));
    }
  }
  let failed = false;
  let result;
  try {
    result = syncSessions(cache, root, (code) => {
      if (code === "missing" || code === "unreadable") failed = true;
    });
  } catch {
    failed = true;
    result = { count: 0, warnings: 0 };
  }
  const { count, warnings } = result;
  if (failed || (input && count === 0)) {
    console.error(
      "No usable session index. Check source permissions and JSONL filenames. No samples loaded.",
    );
    throw Error("Source unavailable");
  }
  console.log("Trace indexed %d sessions.", count);
  if (warnings) console.warn("Some records were only partially indexed.");
  const app = await serveDashboard(
    cache,
    root,
    profile,
    port,
    async (server) => {
      const vite = await createServer({
        envFile: false,
        publicDir: false,
        server: {
          middlewareMode: true,
          host: "127.0.0.1",
          cors: false,
          hmr: { server },
          fs: {
            allow: [
              join(directory, "src"),
              join(directory, "index.html"),
              join(directory, "node_modules"),
              join(repo, "node_modules"),
              join(repo, "packages/sdk/src"),
            ],
            deny: [
              "**/.*/**/*.jsonl",
              "**/*.jsonl",
              "**/.trace/**",
              "**/.env*",
              "**/*.{crt,pem,key}",
              "**/.git/**",
            ],
          },
        },
        plugins: [
          {
            name: "trace-connected",
            transformIndexHtml(html) {
              return html.replace(
                "<head>",
                '<head><meta name="trace-connected" content="1">' +
                  (temp ? '<meta name="trace-synthetic" content="1">' : ""),
              );
            },
          },
        ],
      });
      return { handle: vite.middlewares, close: () => vite.close() };
    },
  );
  const stop = () => void app.close();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  console.log(
    "Trace ready · " +
      (temp ? "Synthetic workspace" : "Selected workspace") +
      " · HMR\nPrivate launch link: " +
      app.url,
  );
  if (!values["no-open"]) openBrowser(app.url);
  await app.closed;
  await app.close();
} catch (error) {
  console.error(
    error.code === "EADDRINUSE"
      ? "Port busy. Try --port 0."
      : "Dashboard unavailable. Check the workspace and build.",
  );
  process.exitCode = 1;
} finally {
  if (temp) rmSync(temp, { recursive: true, force: true });
}
