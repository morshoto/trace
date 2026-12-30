import assert from "node:assert/strict";
import { audit as checkDisclosure } from "./disclosure-audit.mjs";

// Extend the disclosure fixture's markers with this exercise's second
// provider, evaluation controls, superseded wording and private source prose.
const markers = [
  "coral",
  "SENTINEL_B",
  "claude-normal",
  "codex-normal",
  "Initial private wording",
  "I propose a length check.",
  "I chose to test the boundary.",
  "We could test the boundary.",
  "Recorded step 2",
  "Check the dates",
  "Plan a visit",
  "OMIT_INSTRUCTION",
  "OMIT_ARGUMENT",
  "午後",
];
export function audit(bytes) {
  checkDisclosure(bytes);
  const text = String(bytes);
  assert.ok(
    !markers.some(
      (value) =>
        text.includes(value) || text.includes(encodeURIComponent(value)),
    ),
    "Excluded content",
  );
}
