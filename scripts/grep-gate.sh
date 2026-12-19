#!/usr/bin/env bash
# CLAUDE.md quality gate 7: no TODO, FIXME, placeholder, lorem or mock in src/ (tests excluded).
# Allowed uses of "placeholder": the HTML attribute, CSS ::placeholder and the placeholder: variant,
# Radix's data-[placeholder] state, and Tiptap's is-editor-empty hint class.
set -euo pipefail
cd "$(dirname "$0")/.."
# Whole words only, so words like "Mastodon" or "hammock" don't trip it.
hits=$(grep -rnEiw "TODO|FIXME|placeholder|lorem|mock|mocks|mocked" src \
  --include='*.ts' --include='*.tsx' --include='*.css' --include='*.mdx' \
  --exclude='*.test.ts' --exclude-dir=test \
  | grep -vE 'placeholder="|placeholder=\{|::placeholder|placeholder:|data-\[placeholder\]' || true)
if [ -n "$hits" ]; then
  echo "Grep gate failed:"
  echo "$hits"
  exit 1
fi
echo "Grep gate passed."
