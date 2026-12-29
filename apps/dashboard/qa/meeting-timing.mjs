import { arch, cpus, totalmem, platform, release } from "node:os";
import { meeting } from "./meeting-kit.mjs";
import { schedule, summarize } from "./meeting-samples.mjs";

// Deliberately separate from browser CI. Abort on any failure or mismatch
// rather than counting a fast failure or publishing a partial percentile.
const smoke = process.argv.includes("--smoke");
const run = {
  smoke,
  cpu: cpus()[0].model,
  memory: totalmem(),
  arch: arch(),
  platform: platform(),
  release: release(),
  node: process.version,
  targetMs: 1000,
  providers: {},
};
for (const provider of ["codex", "claude"]) {
  const session = await meeting(provider);
  try {
    const rows = [];
    for (const format of smoke ? schedule().slice(0, 4) : schedule()) {
      const { file, ...sample } = await session.run(format);
      rows.push({ format, ...sample });
    }
    run.providers[provider] = {
      chromium: session.page.context().browser().version(),
      input: session.input,
      results: smoke ? rows : summarize(rows),
    };
  } finally {
    await session.close();
  }
}
console.log(JSON.stringify(run));
