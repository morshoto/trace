import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

function fail(route, path, reason) {
  throw Error(`${route} · apps/dashboard/src/pages/${path} · ${reason}`);
}
function source(dir, route, path) {
  const file = join(dir, path);
  if (!existsSync(file)) fail(route, path, "file missing");
  const text = readFileSync(file, "utf8");
  if (!text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "").trim())
    fail(route, path, "empty file");
  return text;
}
const parse = (name, text) =>
  ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true);
function registry(dir) {
  const file = parse("index.ts", source(dir, "registry", "index.ts"));
  const imports = new Map();
  let object;
  for (const statement of file.statements) {
    if (ts.isImportDeclaration(statement)) {
      const named = statement.importClause?.namedBindings;
      if (named && ts.isNamedImports(named))
        for (const binding of named.elements)
          imports.set(binding.name.text, statement.moduleSpecifier.text);
    }
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (declaration.name.getText() !== "pages") continue;
        let value = declaration.initializer;
        while (
          value &&
          (ts.isAsExpression(value) || ts.isSatisfiesExpression(value))
        )
          value = value.expression;
        if (value && ts.isObjectLiteralExpression(value)) object = value;
      }
    }
  }
  if (!object?.properties.length)
    fail("registry", "index.ts", "expected a nonempty pages object");
  return object.properties.map((entry) => {
    if (
      !ts.isPropertyAssignment(entry) ||
      !ts.isIdentifier(entry.initializer) ||
      !entry.name.text
    )
      fail("registry", "index.ts", "map route names to imported components");
    const route = entry.name.text,
      page = entry.initializer.text;
    if (imports.get(page) !== `./${page}/index.js`)
      fail(route, `${page}/index.ts`, "import the named page from its barrel");
    return { route, page };
  });
}

export function inventory(dir = "apps/dashboard/src/pages") {
  const routes = registry(dir);
  for (const { route, page } of routes) {
    const read = (name) => source(dir, route, `${page}/${name}`);
    const component = read(`${page}.tsx`);
    const style = read(`${page}.module.scss`);
    const barrel = read("index.ts");
    const suite = read(`${page}.test.tsx`);
    read(`${page}.stories.tsx`);
    const exported = parse("index.ts", barrel).statements.some(
      (s) =>
        ts.isExportDeclaration(s) &&
        !s.isTypeOnly &&
        s.moduleSpecifier?.text === `./${page}.js` &&
        s.exportClause &&
        ts.isNamedExports(s.exportClause) &&
        s.exportClause.elements.some(
          (e) => !e.isTypeOnly && e.name.text === page,
        ),
    );
    if (!exported) fail(route, `${page}/index.ts`, "re-export the named page");
    const styles = parse(`${page}.tsx`, component).statements.find(
      (s) =>
        ts.isImportDeclaration(s) &&
        s.moduleSpecifier.text === `./${page}.module.scss`,
    )?.importClause?.name?.text;
    if (
      !styles ||
      !component.includes(`${styles}.`) ||
      !/[\w-]+\s*:\s*[^;}]+/.test(style)
    )
      fail(
        route,
        `${page}/${page}.module.scss`,
        "import and use scoped styles",
      );
    if (!/\brender\s*\(/.test(suite) || !/\bexpect\s*\(/.test(suite))
      fail(
        route,
        `${page}/${page}.test.tsx`,
        "render the page and assert behavior",
      );
  }
  for (const entry of readdirSync(dir, { withFileTypes: true }))
    if (entry.isDirectory() && !routes.some((r) => r.page === entry.name))
      fail("registry", "index.ts", `register ${entry.name}`);
  return routes;
}

export function verifyEvidence(routes, report, index) {
  return routes.map(({ route, page }) => {
    const prefix = `${page}/${page}`;
    const suite = report.testResults.find((r) =>
      r.name.endsWith(`/apps/dashboard/src/pages/${prefix}.test.tsx`),
    );
    if (
      !suite?.assertionResults.length ||
      suite.assertionResults.some((test) => test.status !== "passed")
    )
      fail(
        route,
        `${prefix}.test.tsx`,
        "expected collected, passing page tests with no skips",
      );
    const stories = Object.values(index.entries).filter(
      (entry) =>
        entry.type === "story" &&
        entry.componentPath === `./src/pages/${page}/index.ts` &&
        entry.title === `Pages/${page}` &&
        entry.importPath.endsWith(`/src/pages/${prefix}.stories.tsx`),
    );
    const first = stories.find((s) => s.id.endsWith("--default"));
    if (!first)
      fail(
        route,
        `${prefix}.stories.tsx`,
        `register Pages/${page} with a Default story`,
      );
    return {
      route,
      page,
      tests: suite.assertionResults.length,
      stories: stories.map((s) => s.id),
      defaultId: first.id,
    };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  inventory();
