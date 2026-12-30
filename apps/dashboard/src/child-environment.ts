// Only the evaluator worker needs the trusted launch configuration.
export function childEnvironment(source: NodeJS.ProcessEnv = process.env) {
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(source)) {
    if (value !== undefined && !/^TRACE_CODEX_/i.test(name)) env[name] = value;
  }
  return env;
}
