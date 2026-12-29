#!/bin/sh
set -eu
for path in logs/run.log .codex/sessions/sample.jsonl .claude/projects/session.jsonl \
  .trace/index.sqlite .cache/report.json raw/input.json sessions/a.json transcripts/a.txt \
  .env.local .npmrc credentials.json secrets/api.key auth.json private.pem; do
  git check-ignore -q --no-index "$path" || { echo "Exposed $path"; exit 1; }
done
for path in fixtures/synthetic/session.jsonl fixtures/synthetic/example.json .env.example; do
  if git check-ignore -q --no-index "$path"; then echo "Hidden $path"; exit 1; fi
done
