#!/usr/bin/env bash
set -euo pipefail

PASTRY_HOST="https://pastry.volyx.in"
SYNTAX="auto"
TITLE=""

usage() {
  echo "Usage: pastry.sh [-m] [-t title] [file]" >&2
  echo "       cat file | pastry.sh [-m] [-t title]" >&2
  echo "  -m  force markdown rendering" >&2
  echo "  -t  paste title" >&2
  exit 1
}

while getopts ":mt:" opt; do
  case $opt in
    m) SYNTAX="markdown" ;;
    t) TITLE="$OPTARG" ;;
    *) usage ;;
  esac
done
shift $((OPTIND - 1))

# Read from file arg or stdin
TMPFILE=$(mktemp)
trap 'rm -f "$TMPFILE"' EXIT

if [[ $# -gt 0 ]]; then
  cp "$1" "$TMPFILE"
  # Use filename as title if not set
  [[ -z "$TITLE" ]] && TITLE=$(basename "$1")
else
  cat > "$TMPFILE"
fi

if [[ ! -s "$TMPFILE" ]]; then
  echo "error: no content" >&2
  exit 1
fi

# Auto-detect markdown
if [[ "$SYNTAX" == "auto" ]]; then
  if grep -qE '^#{1,6} |^\*\*|^```|^> |^\- \[' "$TMPFILE" 2>/dev/null; then
    SYNTAX="markdown"
  else
    SYNTAX="text"
  fi
fi

# Extract title from first heading if still unset
if [[ -z "$TITLE" ]]; then
  TITLE=$(grep -m1 -E '^#{1,3} ' "$TMPFILE" | sed 's/^#{1,3}[[:space:]]*//' || true)
fi

URL=$(curl -sS --fail \
  -X POST "$PASTRY_HOST/" \
  -H "Accept: text/plain" \
  --data-urlencode "content@$TMPFILE" \
  --data-urlencode "title=$TITLE" \
  --data-urlencode "syntax=$SYNTAX")

echo "$URL"

# Copy to clipboard if available
if command -v pbcopy &>/dev/null; then
  printf '%s' "$URL" | pbcopy
  echo "(copied to clipboard)" >&2
elif command -v xclip &>/dev/null; then
  printf '%s' "$URL" | xclip -selection clipboard
  echo "(copied to clipboard)" >&2
fi
