#!/bin/sh
set -eu
cd .github
for pair in bug:Bug chore:Chore design:Design docs:Docs epic:Epic feature:Feature improvement:perf qa:QA; do
  file=ISSUE_TEMPLATE/${pair%:*}.md
  grep -Fq "title: \"[${pair#*:}] \"" "$file"
  grep -iq 'synthetic' "$file"
  grep -Eq '^labels: "(bug|enhancement|documentation)?"$' "$file"
done
if grep -inE 'Framekit|Final Cut|MCP|timeline/media|/Users/' ISSUE_TEMPLATE/*.md pull_request_template.md; then exit 1; fi
for term in method limitations 'reproducible evidence'; do grep -iq "$term" ISSUE_TEMPLATE/chore.md; done
for file in ISSUE_TEMPLATE/bug.md pull_request_template.md; do grep -iq sanitized "$file"; done
