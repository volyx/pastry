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
- Temporary file uploads (up to 10 MB) that expire after 1, 12, 24 or 72 hours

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

# Upload a temporary file (default expiry: 24h)
pastry -u screenshot.png

# Upload with a 1-hour expiry
pastry -u -e 1 build.zip

# Raw curl
curl -F file=@build.zip -F expire=12 -H 'Accept: text/plain' https://pastry.volyx.in/upload
```

The URL is printed to stdout and copied to clipboard automatically (macOS `pbcopy`, Linux `xclip`).

### Options

| Flag | Description |
|------|-------------|
| `-m` | Force Markdown rendering |
| `-t <title>` | Set paste title |
| `-u` | Upload as a temporary file (max 10 MB) instead of a text paste |
| `-e <hours>` | File expiry: `1`, `12`, `24` (default) or `72` |
| `[file]` | Read from file instead of stdin |

## URL structure

| URL | Description |
|-----|-------------|
| `https://pastry.volyx.in/` | Create a new paste |
| `https://pastry.volyx.in/:id` | View paste (text or Markdown) |
| `https://pastry.volyx.in/:id?view=markdown` | Force Markdown view |
| `https://pastry.volyx.in/:id/raw` | Raw plaintext |
| `POST https://pastry.volyx.in/upload` | Upload a temporary file (`file`, `expire` fields) |
| `https://pastry.volyx.in/f/:id.ext` | Download a temporary file (extension optional) |

## Development

```bash
bun install
bun run dev       # local dev server on :8787
bun run deploy    # deploy to Cloudflare
```

Requires a Cloudflare account with Workers and KV enabled. Update the KV namespace IDs in `wrangler.toml` before deploying.
