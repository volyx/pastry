# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
bun run dev      # local dev server (wrangler dev, default port 8787)
bun run deploy   # deploy to Cloudflare Workers
bun run cf-typegen  # regenerate wrangler KV/binding types
bunx tsc --noEmit   # type-check
```

There are no tests. Verify changes by running `bun run dev` and curling locally. Note: under `wrangler dev`, `url.origin` is the production custom domain, so returned URLs point at prod — swap the host to `localhost:8787` when testing.

## Architecture

Single-file Cloudflare Worker (`src/index.ts`) with no framework. All HTML, CSS, and routing live in that one file.

**Storage — one KV namespace (`PASTES`) for three purposes:**
- Pastes: key = 8-char alphanumeric ID, value = JSON `{content, title, syntax, created_at}`
- Temporary files: key = `f:<id>`, value = raw bytes, KV metadata = `{name, type, size, created_at, expires_at}`; expiry via `expirationTtl`
- Rate limit buckets: key = `rl:<ip>`, value = JSON array of timestamps, TTL 120s

**Request routing** (all in the `fetch` export):
- `GET|HEAD /` → home page form
- `POST /` → create paste; returns `303` redirect, or plain URL if `Accept: text/plain` (CLI mode)
- `GET /:id` → view paste; mode defaults to paste's `syntax`, overridable with `?view=markdown`
- `GET /:id/raw` → raw `text/plain` response
- `POST /upload` → multipart (`file`, `expire` hours); returns plain URL with `Accept: text/plain`, else an HTML result page
- `GET|HEAD /f/:id(.ext)` → serve file; always `nosniff` + `CSP: sandbox`, and `inline` only for raster images/video/audio/pdf/text-plain (everything else is `attachment`, to avoid same-origin XSS)

**CLI script (`pastry.sh`):** reads stdin or a file arg, auto-detects markdown by pattern matching, POSTs with `Accept: text/plain` to get back just the URL, then copies it to clipboard via `pbcopy`/`xclip`. `-u [-e hours]` uploads a temporary file to `/upload` instead. `PASTRY_HOST` env var overrides the target host.

**Constraints:**
- Paste size limit: 500 KB
- Rate limit: 10 POSTs/min per IP (enforced in worker via KV)
- Paste TTL: 1 year
- File uploads: max 10 MB, expiry one of 1/12/24/72 hours (shares the 10/min rate limit with pastes)
- IDs are 8 chars from `[a-zA-Z0-9]`, matched in routes with regex `[A-Za-z0-9]{6,12}`

## Deployment

Deployed to `pastry.volyx.in` as a Cloudflare Workers custom domain (not a route — custom domain handles DNS automatically). KV namespace IDs are committed in `wrangler.toml`.
