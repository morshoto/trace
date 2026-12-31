// The distribution links this module in place of the experimental transport.
// An unavailable adapter must never turn a remote request into a local run.
export function codexEvaluator(): undefined {
  return undefined;
}

export function checkCodex(): never {
  throw Error("External evaluation is unavailable in this build");
}

export { checkCodex as consent };
