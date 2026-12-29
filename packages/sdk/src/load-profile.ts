import { createHash } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
  realpathSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { isAlias, parseDocument, visit } from "yaml";
import {
  defaultProfile,
  type EvaluationProfile,
  EvaluationProfileSchema,
} from "./profile.js";

// Only these fixed diagnostics may cross the CLI boundary.
export class ProfileError extends Error {}

function readText(path: string, limit: number) {
  const before = lstatSync(path);
  if (
    !before.isFile() ||
    before.nlink !== 1 ||
    before.size > limit ||
    realpathSync(path) !== path
  )
    throw Error();
  const fd = openSync(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const opened = fstatSync(fd);
    if (
      !opened.isFile() ||
      opened.nlink !== 1 ||
      opened.ino !== before.ino ||
      opened.dev !== before.dev ||
      realpathSync(path) !== path
    )
      throw Error();
    const bytes = Buffer.alloc(before.size + 1);
    let count = 0;
    while (count < bytes.length) {
      const n = readSync(fd, bytes, count, bytes.length - count, null);
      if (!n) break;
      count += n;
    }
    if (count !== before.size) throw Error();
    return new TextDecoder("utf-8", { fatal: true }).decode(
      bytes.subarray(0, count),
    );
  } finally {
    closeSync(fd);
  }
}

function parseYaml(file: string) {
  try {
    const path = resolve(file);
    const root = realpathSync(dirname(path));
    const source = readText(join(root, basename(path)), 1024 * 1024);
    const doc = parseDocument(source, {
      schema: "core",
      stringKeys: true,
      prettyErrors: false,
      resolveKnownTags: false,
    });
    if (doc.errors.length || doc.warnings.length) throw Error();
    visit(doc, {
      Node(_, node, parents) {
        if (parents.length > 16 || isAlias(node) || node.tag || node.anchor)
          throw Error();
      },
    });
    const value: unknown = doc.toJS({ maxAliasCount: 0 });
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw Error();
    return { root, fields: value as Record<string, unknown> };
  } catch {
    throw new ProfileError(
      "Use a readable YAML profile with unique keys and no tags, anchors or aliases.",
    );
  }
}

function readPrompt(root: string, file: unknown) {
  try {
    if (
      typeof file !== "string" ||
      !file.endsWith(".md") ||
      /[\\:\p{Cc}]/u.test(file) ||
      file.split("/").some((part) => !part || part === "." || part === "..")
    )
      throw Error();
    return readText(join(root, file), 128 * 1024);
  } catch {
    throw new ProfileError(
      "Set promptFile to a readable UTF-8 .md file inside the profile directory without links.",
    );
  }
}

function teamProfile(file: string) {
  const { root, fields } = parseYaml(file);
  const { promptFile, ...config } = fields;
  if (Object.hasOwn(config, "prompt"))
    throw new ProfileError("Use promptFile instead of an inline prompt.");
  const result = EvaluationProfileSchema.safeParse({
    ...config,
    prompt: readPrompt(root, promptFile),
  });
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  if (issue.path[0] === "aggregation")
    throw new ProfileError("Set aggregation to observed-weight.");
  if (issue.path[0] === "missing")
    throw new ProfileError("Set missing to exclude.");
  if (issue.message === "Duplicate metric ID")
    throw new ProfileError(
      "Duplicate metric ID. Assign a unique ID to each metric.",
    );
  // Zod paths contain schema-defined keys and array indices, not input values.
  const field = issue.path.join(".") || "profile";
  throw new ProfileError(
    "Invalid profile field " +
      field +
      ". Check the version 1 schema and allowed values.",
  );
}

const digest = (text: string) =>
  createHash("sha256").update(text).digest("hex");
export function loadProfile(file?: string) {
  const profile: EvaluationProfile =
    file === undefined ? defaultProfile() : teamProfile(file);
  // Strict schema output has fixed key order. Metric and anchor order is meaningful.
  const { prompt, ...config } = profile;
  return {
    profile,
    promptHash: digest(prompt),
    configHash: digest(JSON.stringify(config)),
  };
}
