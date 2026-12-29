import assert from "node:assert/strict";
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";
import { inventory, verifyEvidence } from "../apps/dashboard/qa/pages.mjs";

const original = "apps/dashboard/src/pages";
const catalog = "apps/dashboard/storybook-static/index.json";

test("every registered page has five meaningful files, passed tests and a discovered story", () => {
  const routes = inventory(original);
  const report = JSON.parse(
    readFileSync(process.env.TRACE_PAGE_RESULTS, "utf8"),
  );
  const index = JSON.parse(readFileSync(catalog, "utf8"));
  const coverage = verifyEvidence(routes, report, index);
  for (const row of coverage)
    console.log(
      row.route,
      row.page,
      row.tests,
      "tests",
      row.stories.length,
      "stories",
      row.defaultId,
    );
  assert.ok(coverage.length > 0);
});

test("disposable mutations identify the route and actionable file", (t) => {
  const tmp = mkdtempSync(join(tmpdir(), "trace-pages-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const copy = join(tmp, "pages");
  cpSync(original, copy, { recursive: true });
  const [first] = inventory(copy);
  const { route, page } = first;
  function rejects(run, file) {
    assert.throws(
      run,
      (error) => error.message.includes(route) && error.message.includes(file),
    );
  }
  for (const file of [
    `${page}.tsx`,
    `${page}.module.scss`,
    "index.ts",
    `${page}.test.tsx`,
    `${page}.stories.tsx`,
  ]) {
    const path = join(copy, page, file);
    const bytes = readFileSync(path);
    rmSync(path);
    rejects(() => inventory(copy), file);
    writeFileSync(path, "/* placeholder */");
    rejects(() => inventory(copy), file);
    writeFileSync(path, bytes);
  }
  const report = JSON.parse(
    readFileSync(process.env.TRACE_PAGE_RESULTS, "utf8"),
  );
  const index = JSON.parse(readFileSync(catalog, "utf8"));
  const routes = inventory(copy);
  const absentTests = {
    ...report,
    testResults: report.testResults.filter(
      (s) => !s.name.endsWith(`/${page}.test.tsx`),
    ),
  };
  rejects(() => verifyEvidence(routes, absentTests, index), `${page}.test.tsx`);
  const indexCopy = join(tmp, "index.json");
  for (const [id, entry] of Object.entries(index.entries))
    if (entry.title === `Pages/${page}`) delete index.entries[id];
  writeFileSync(indexCopy, JSON.stringify(index));
  rejects(
    () =>
      verifyEvidence(
        routes,
        report,
        JSON.parse(readFileSync(indexCopy, "utf8")),
      ),
    `${page}.stories.tsx`,
  );
  const registry = join(copy, "index.ts");
  const source = readFileSync(registry, "utf8");
  writeFileSync(
    registry,
    'import { Future } from "./Future/index.js";\n' +
      source.replace(/(const pages\s*=\s*\{)/, "$1future: Future,"),
  );
  assert.throws(() => inventory(copy), /future.*Future\/Future\.tsx/);
});

test("a catalog entry for another component cannot cover a route", () => {
  const routes = inventory(original);
  const { page, route } = routes[0];
  const report = JSON.parse(
    readFileSync(process.env.TRACE_PAGE_RESULTS, "utf8"),
  );
  const index = JSON.parse(readFileSync(catalog, "utf8"));
  for (const entry of Object.values(index.entries))
    if (entry.title === `Pages/${page}`)
      entry.componentPath = "./src/pages/Other/index.ts";
  assert.throws(
    () => verifyEvidence(routes, report, index),
    (error) =>
      error.message.includes(route) &&
      error.message.includes(`${page}.stories.tsx`),
  );
});

test("each barrel exposes both the page and its public props", (t) => {
  const tmp = mkdtempSync(join(tmpdir(), "trace-exports-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const copy = join(tmp, "pages");
  cpSync(original, copy, { recursive: true });
  for (const { page, route } of inventory(copy)) {
    const path = join(copy, page, "index.ts");
    const source = readFileSync(path);
    for (const only of [page, `type ${page}Props`]) {
      writeFileSync(path, `export { ${only} } from "./${page}.js";`);
      assert.throws(
        () => inventory(copy),
        new RegExp(`${route}.*${page}/index.ts`),
      );
    }
    writeFileSync(path, source);
  }
});
