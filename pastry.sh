#!/usr/bin/env bash
set -euo pipefail

PASTRY_HOST="${PASTRY_HOST:-https://pastry.volyx.in}"
SYNTAX="auto"
TITLE=""
UPLOAD=0
EXPIRE=24

usage() {
  echo "Usage: pastry.sh [-m] [-t title] [file]" >&2
  echo "       cat file | pastry.sh [-m] [-t title]" >&2
  echo "       pastry.sh -u [-e hours] [file]      (temporary file upload, max 10 MB)" >&2
  echo "  -m  force markdown rendering" >&2
  echo "  -t  paste title" >&2
  echo "  -u  upload as a temporary file instead of a text paste" >&2
  echo "  -e  file expiry in hours: 1, 12, 24 (default) or 72" >&2
  exit 1
}

copy_url() {
  echo "$1"
  if command -v pbcopy &>/dev/null; then
    printf '%s' "$1" | pbcopy
    echo "(copied to clipboard)" >&2
  elif command -v xclip &>/dev/null; then
    printf '%s' "$1" | xclip -selection clipboard
    echo "(copied to clipboard)" >&2
  fi
}

while getopts ":mt:ue:" opt; do
  case $opt in
    m) SYNTAX="markdown" ;;
    t) TITLE="$OPTARG" ;;
    u) UPLOAD=1 ;;
    e) EXPIRE="$OPTARG" ;;
    *) usage ;;
  esac
done
shift $((OPTIND - 1))

if [[ "$UPLOAD" == 1 ]]; then
  case "$EXPIRE" in
    1|12|24|72) ;;
    *) echo "error: -e must be 1, 12, 24 or 72" >&2; exit 1 ;;
  esac

  if [[ $# -gt 0 ]]; then
    FILE="$1"
    [[ -f "$FILE" ]] || { echo "error: no such file: $FILE" >&2; exit 1; }
    FORM_FILE="file=@$FILE"
  else
    UPTMP=$(mktemp)
    trap 'rm -f "$UPTMP"' EXIT
    cat > "$UPTMP"
    FILE="$UPTMP"
    FORM_FILE="file=@$FILE;filename=stdin.bin"
  fi

  [[ -s "$FILE" ]] || { echo "error: file is empty" >&2; exit 1; }
  SIZE=$(wc -c < "$FILE" | tr -d ' ')
  if (( SIZE > 10 * 1024 * 1024 )); then
    echo "error: file too large (max 10 MB)" >&2
    exit 1
  fi

  URL=$(curl -sS --fail-with-body \
    -X POST "$PASTRY_HOST/upload" \
    -H "Accept: text/plain" \
    -F "$FORM_FILE" \
    -F "expire=$EXPIRE")
  copy_url "$URL"
  exit 0
fi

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

copy_url "$URL"
