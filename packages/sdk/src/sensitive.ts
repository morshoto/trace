export function sensitive(value: string) {
  const text = value.normalize("NFKC");
  return (
    text.toUpperCase().includes("-----BEGIN") ||
    /(?:token|password|secret|api[ _-]?key)\s*[:=]|bearer\s+/i.test(text) ||
    /sk[-_][a-z0-9_-]{8,}|gh[pousr]_[a-z0-9]{12,}|github_pat_|xox[baprs]-[a-z0-9-]{8,}|AKIA[A-Z0-9]{16}|\b[a-f0-9]{64}\b/i.test(
      text,
    ) ||
    /\\|(?:^|[^<])\/|(?:^|\s)\.env(?:\.|\s|$)/u.test(text)
  );
}
