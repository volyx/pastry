# 🥐 Pastry

A minimal pastebin alternative hosted on Cloudflare Workers with text and Markdown rendering.

**Live at: https://pastry.volyx.in**

## Features

- Plain text and Markdown rendering
- Raw view (`/id/raw`) for piping and scripting
- Auto-detects Markdown content
- Dark UI
- Pastes stored in Cloudflare KV (1-year TTL)
- 500 KB size limit

## CLI usage

### Install

```bash
curl -o /usr/local/bin/pastry https://raw.githubusercontent.com/volyx/pastry/main/pastry.sh
chmod +x /usr/local/bin/pastry
```

Or copy from this repo:

```bash
cp pastry.sh /usr/local/bin/pastry
```

### Examples

```bash
# Pipe stdin
cat README.md | pastry

# Upload a file directly
pastry README.md

# Force Markdown rendering
cat notes.txt | pastry -m

# Set a custom title
cat file.txt | pastry -t "My Notes"

# Combine flags
pastry -m -t "Architecture Doc" REACT_ARCHITECTURE.md
```

The URL is printed to stdout and copied to clipboard automatically (macOS `pbcopy`, Linux `xclip`).

### Options

| Flag | Description |
|------|-------------|
| `-m` | Force Markdown rendering |
| `-t <title>` | Set paste title |
| `[file]` | Read from file instead of stdin |

## URL structure

| URL | Description |
|-----|-------------|
| `https://pastry.volyx.in/` | Create a new paste |
| `https://pastry.volyx.in/:id` | View paste (text or Markdown) |
| `https://pastry.volyx.in/:id?view=markdown` | Force Markdown view |
| `https://pastry.volyx.in/:id/raw` | Raw plaintext |

## Development

```bash
bun install
bun run dev       # local dev server on :8787
bun run deploy    # deploy to Cloudflare
```

Requires a Cloudflare account with Workers and KV enabled. Update the KV namespace IDs in `wrangler.toml` before deploying.
