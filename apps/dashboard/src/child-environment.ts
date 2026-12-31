// Exclude provider settings before looking up values, even for the worker.
export function childEnvironment(source: NodeJS.ProcessEnv = process.env) {
  const env: Record<string, string> = {};
  for (const name of Object.keys(source)) {
    if (/^(TRACE_CODEX_|(?:OPENAI|CODEX|ANTHROPIC)_API_KEY$)/i.test(name))
      continue;
    const value = source[name];
    if (value !== undefined) env[name] = value;
  }
  return env;
}
