import { marked } from "marked";

export interface Env {
  PASTES: KVNamespace;
}

// Per-IP rate limit: max 10 POSTs per minute
const RATE_LIMIT = 10;
const RATE_WINDOW_MS = 60_000;

async function checkRateLimit(env: Env, ip: string): Promise<boolean> {
  const key = `rl:${ip}`;
  const raw = await env.PASTES.get(key);
  const now = Date.now();
  const hits: number[] = raw ? JSON.parse(raw) : [];
  const recent = hits.filter((t) => now - t < RATE_WINDOW_MS);
  if (recent.length >= RATE_LIMIT) return false;
  recent.push(now);
  await env.PASTES.put(key, JSON.stringify(recent), { expirationTtl: 120 });
  return true;
}

interface Paste {
  content: string;
  title: string;
  syntax: string;
  created_at: number;
}

function generateId(): string {
  const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let id = "";
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  for (const b of bytes) {
    id += chars[b % chars.length];
  }
  return id;
}

// Temporary file uploads (litterbox-style)
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const EXPIRY_HOURS = [1, 12, 24, 72];
const DEFAULT_EXPIRY_HOURS = 24;

interface FileMeta {
  name: string;
  type: string;
  size: number;
  created_at: number;
  expires_at: number;
}

function formatBytes(n: number): string {
  if (n < 1024) return n + " B";
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
  return (n / (1024 * 1024)).toFixed(1) + " MB";
}

function fileExt(name: string): string {
  const m = name.match(/\.([A-Za-z0-9]{1,10})$/);
  return m ? "." + m[1].toLowerCase() : "";
}

// Types safe to render inline on our origin; everything else is forced to download.
function isInlineSafe(type: string): boolean {
  const t = type.toLowerCase().split(";")[0].trim();
  if (t === "image/svg+xml") return false;
  return (
    t.startsWith("image/") ||
    t.startsWith("video/") ||
    t.startsWith("audio/") ||
    t === "application/pdf" ||
    t === "text/plain"
  );
}

function formatUtc(ts: number): string {
  return new Date(ts).toISOString().replace("T", " ").slice(0, 19) + " UTC";
}

const CSS = `
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
  :root {
    --bg: #0d1117; --surface: #161b22; --border: #30363d;
    --text: #e6edf3; --muted: #8b949e; --accent: #f78166;
    --green: #3fb950; --link: #58a6ff;
  }
  body { background: var(--bg); color: var(--text); font-family: 'Segoe UI', system-ui, sans-serif; min-height: 100vh; }
  a { color: var(--link); text-decoration: none; }
  a:hover { text-decoration: underline; }
  header { background: var(--surface); border-bottom: 1px solid var(--border); padding: 0.75rem 1.5rem; display: flex; align-items: center; gap: 1rem; }
  header .logo { font-size: 1.3rem; font-weight: 700; color: var(--accent); letter-spacing: -0.5px; }
  header .logo span { color: var(--text); }
  header nav { margin-left: auto; display: flex; gap: 0.75rem; }
  .container { max-width: 900px; margin: 0 auto; padding: 2rem 1rem; }
  .form-group { margin-bottom: 1rem; }
  label { display: block; font-size: 0.85rem; color: var(--muted); margin-bottom: 0.35rem; }
  input[type=text], select, textarea {
    width: 100%; background: var(--surface); border: 1px solid var(--border);
    color: var(--text); border-radius: 6px; padding: 0.55rem 0.75rem; font-size: 0.95rem;
    font-family: inherit; outline: none; transition: border-color 0.15s;
  }
  input[type=text]:focus, select:focus, textarea:focus { border-color: var(--link); }
  textarea { font-family: 'Cascadia Code', 'Fira Code', 'Consolas', monospace; font-size: 0.9rem; resize: vertical; min-height: 380px; line-height: 1.5; }
  select option { background: var(--surface); }
  .btn {
    display: inline-block; padding: 0.5rem 1.1rem; border-radius: 6px; border: none;
    font-size: 0.9rem; font-weight: 600; cursor: pointer; transition: opacity 0.15s;
  }
  .btn:hover { opacity: 0.85; }
  .btn-primary { background: var(--green); color: #000; }
  .btn-secondary { background: var(--surface); color: var(--text); border: 1px solid var(--border); }
  .actions { display: flex; gap: 0.6rem; flex-wrap: wrap; margin-bottom: 1.25rem; }
  .meta { color: var(--muted); font-size: 0.8rem; margin-bottom: 1.25rem; display: flex; gap: 1rem; flex-wrap: wrap; }
  .paste-title { font-size: 1.4rem; font-weight: 600; margin-bottom: 0.4rem; }
  pre { background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 1.25rem; overflow-x: auto; }
  pre code { font-family: 'Cascadia Code', 'Fira Code', 'Consolas', monospace; font-size: 0.875rem; line-height: 1.6; color: var(--text); }
  .markdown-body { background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 1.75rem; line-height: 1.7; }
  .markdown-body h1,.markdown-body h2,.markdown-body h3 { border-bottom: 1px solid var(--border); padding-bottom: 0.3em; margin: 1.2em 0 0.6em; }
  .markdown-body h1 { font-size: 1.8em; } .markdown-body h2 { font-size: 1.4em; } .markdown-body h3 { font-size: 1.15em; }
  .markdown-body p { margin: 0.8em 0; }
  .markdown-body ul,.markdown-body ol { padding-left: 1.8em; margin: 0.6em 0; }
  .markdown-body li { margin: 0.25em 0; }
  .markdown-body code { background: var(--bg); border: 1px solid var(--border); border-radius: 4px; padding: 0.15em 0.4em; font-family: 'Cascadia Code','Fira Code','Consolas',monospace; font-size: 0.875em; }
  .markdown-body pre { margin: 1em 0; }
  .markdown-body pre code { background: none; border: none; padding: 0; }
  .markdown-body blockquote { border-left: 3px solid var(--border); padding-left: 1em; color: var(--muted); margin: 0.8em 0; }
  .markdown-body table { border-collapse: collapse; width: 100%; margin: 1em 0; }
  .markdown-body th,.markdown-body td { border: 1px solid var(--border); padding: 0.5em 0.75em; }
  .markdown-body th { background: var(--bg); font-weight: 600; }
  .markdown-body a { color: var(--link); }
  .markdown-body hr { border: none; border-top: 1px solid var(--border); margin: 1.5em 0; }
  .badge { display: inline-block; padding: 0.15em 0.5em; border-radius: 4px; font-size: 0.75rem; background: var(--border); color: var(--text); }
  .hero { text-align: center; padding: 3rem 0 2rem; }
  .hero h1 { font-size: 2.5rem; font-weight: 800; color: var(--accent); }
  .hero p { color: var(--muted); margin-top: 0.5rem; font-size: 1.05rem; }
  .top-row { display: flex; gap: 1rem; }
  .top-row .form-group { flex: 1; }
  .line-count { color: var(--muted); font-size: 0.78rem; margin-top: 0.3rem; text-align: right; }
  .section-title { font-size: 1.15rem; font-weight: 600; margin: 2.5rem 0 1rem; padding-top: 1.5rem; border-top: 1px solid var(--border); }
  input[type=file] {
    width: 100%; background: var(--surface); border: 1px dashed var(--border);
    color: var(--text); border-radius: 6px; padding: 0.9rem 0.75rem; font-size: 0.9rem; font-family: inherit;
  }
  input[type=file]::file-selector-button {
    background: var(--bg); color: var(--text); border: 1px solid var(--border); border-radius: 6px;
    padding: 0.35rem 0.8rem; margin-right: 0.75rem; cursor: pointer; font-family: inherit;
  }
  .hint { color: var(--muted); font-size: 0.78rem; margin-top: 0.3rem; }
  .error { color: var(--accent); font-size: 0.85rem; margin-top: 0.4rem; }
  .url-box { display: flex; gap: 0.6rem; margin: 1rem 0 1.25rem; }
  .url-box input { flex: 1; font-family: 'Cascadia Code', 'Fira Code', 'Consolas', monospace; }
  @media (max-width: 600px) { .top-row { flex-direction: column; gap: 0; } .top-row .form-group { flex: 1 1 auto !important; } }
`;

interface OgMeta {
  url: string;
  description?: string;
  type?: "website" | "article";
}

function layout(title: string, body: string, og?: OgMeta): Response {
  const ogTitle = escapeHtml(`${title} — Pastry`);
  const ogDesc = escapeHtml(og?.description ?? "Fast, simple paste sharing — text, markdown & temporary files");
  const ogUrl = escapeHtml(og?.url ?? "https://pastry.volyx.in");
  const ogType = og?.type ?? "website";
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)} — Pastry</title>
  <meta name="description" content="${ogDesc}" />
  <meta property="og:type" content="${ogType}" />
  <meta property="og:site_name" content="Pastry" />
  <meta property="og:title" content="${ogTitle}" />
  <meta property="og:description" content="${ogDesc}" />
  <meta property="og:url" content="${ogUrl}" />
  <meta name="twitter:card" content="summary" />
  <meta name="twitter:title" content="${ogTitle}" />
  <meta name="twitter:description" content="${ogDesc}" />
  <style>${CSS}</style>
</head>
<body>
  <header>
    <a class="logo" href="/"><span>🥐</span> pastry</a>
    <nav>
      <a href="/" class="btn btn-secondary" style="padding:0.35rem 0.85rem;font-size:0.85rem;">New paste</a>
    </nav>
  </header>
  <div class="container">${body}</div>
</body>
</html>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function homePage(): Response {
  const body = `
    <div class="hero">
      <h1>🥐 Pastry</h1>
      <p>Fast, simple paste sharing — text, markdown &amp; temporary files</p>
    </div>
    <form method="POST" action="/">
      <div class="top-row">
        <div class="form-group">
          <label for="title">Title (optional)</label>
          <input type="text" id="title" name="title" placeholder="Untitled paste" maxlength="200" />
        </div>
        <div class="form-group" style="flex:0 0 160px">
          <label for="syntax">View as</label>
          <select id="syntax" name="syntax">
            <option value="text">Plain text</option>
            <option value="markdown">Markdown</option>
          </select>
        </div>
      </div>
      <div class="form-group">
        <label for="content">Content</label>
        <textarea id="content" name="content" placeholder="Paste your text here…" required></textarea>
        <div class="line-count" id="lc">0 lines · 0 chars</div>
      </div>
      <button type="submit" class="btn btn-primary">Create paste</button>
    </form>

    <div class="section-title" id="upload">Upload a temporary file</div>
    <form method="POST" action="/upload" enctype="multipart/form-data" id="upload-form">
      <div class="top-row">
        <div class="form-group">
          <label for="file">File (max ${formatBytes(MAX_FILE_BYTES)})</label>
          <input type="file" id="file" name="file" required />
          <div class="error" id="file-err" hidden></div>
        </div>
        <div class="form-group" style="flex:0 0 160px">
          <label for="expire">Expire after</label>
          <select id="expire" name="expire">
            ${EXPIRY_HOURS.map(
              (h) => `<option value="${h}"${h === DEFAULT_EXPIRY_HOURS ? " selected" : ""}>${h} hour${h === 1 ? "" : "s"}</option>`
            ).join("")}
          </select>
        </div>
      </div>
      <button type="submit" class="btn btn-primary">Upload file</button>
      <div class="hint">Files are deleted automatically when they expire.</div>
    </form>
    <script>
      const ta = document.getElementById('content');
      const lc = document.getElementById('lc');
      function update() {
        const lines = ta.value ? ta.value.split('\\n').length : 0;
        lc.textContent = lines + ' lines · ' + ta.value.length + ' chars';
      }
      ta.addEventListener('input', update);

      const MAX = ${MAX_FILE_BYTES};
      const fi = document.getElementById('file');
      const fe = document.getElementById('file-err');
      function checkFile() {
        const f = fi.files && fi.files[0];
        const tooBig = !!f && f.size > MAX;
        fe.hidden = !tooBig;
        fe.textContent = tooBig ? 'File is too large (max ${formatBytes(MAX_FILE_BYTES)})' : '';
        return !tooBig;
      }
      fi.addEventListener('change', checkFile);
      document.getElementById('upload-form').addEventListener('submit', (e) => {
        if (!checkFile()) e.preventDefault();
      });
    </script>
  `;
  return layout("New paste", body, { url: "https://pastry.volyx.in", type: "website" });
}

function timeAgo(ts: number): string {
  const secs = Math.floor((Date.now() - ts) / 1000);
  if (secs < 60) return "just now";
  if (secs < 3600) return Math.floor(secs / 60) + "m ago";
  if (secs < 86400) return Math.floor(secs / 3600) + "h ago";
  return Math.floor(secs / 86400) + "d ago";
}

async function viewPaste(
  id: string,
  paste: Paste,
  mode: "text" | "markdown" | "raw",
  url: URL
): Promise<Response> {
  if (mode === "raw") {
    return new Response(paste.content, {
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const lineCount = paste.content.split("\n").length;
  const charCount = paste.content.length;
  const title = paste.title || "Untitled paste";
  const created = new Date(paste.created_at).toISOString().replace("T", " ").slice(0, 19) + " UTC";
  const description = paste.content.replace(/\s+/g, " ").trim().slice(0, 160);

  const textUrl = `/${id}`;
  const mdUrl = `/${id}?view=markdown`;
  const rawUrl = `/${id}/raw`;

  let contentHtml: string;
  if (mode === "markdown") {
    const rendered = await marked(paste.content, { gfm: true });
    contentHtml = `<div class="markdown-body">${rendered}</div>`;
  } else {
    contentHtml = `<pre><code>${escapeHtml(paste.content)}</code></pre>`;
  }

  const isMarkdown = mode === "markdown";
  const body = `
    <div class="paste-title">${escapeHtml(title)}</div>
    <div class="meta">
      <span>${created}</span>
      <span>${lineCount} lines</span>
      <span>${charCount} chars</span>
      <span class="badge">${paste.syntax}</span>
    </div>
    <div class="actions">
      <a href="${textUrl}" class="btn ${!isMarkdown ? "btn-primary" : "btn-secondary"}">Text</a>
      <a href="${mdUrl}" class="btn ${isMarkdown ? "btn-primary" : "btn-secondary"}">Markdown</a>
      <a href="${rawUrl}" class="btn btn-secondary">Raw</a>
      <a href="/" class="btn btn-secondary">New paste</a>
    </div>
    ${contentHtml}
  `;
  return layout(title, body, {
    url: `${url.origin}/${id}`,
    description,
    type: "article",
  });
}

function uploadedPage(fileUrl: string, meta: FileMeta, hours: number): Response {
  const body = `
    <div class="paste-title">File uploaded</div>
    <div class="meta">
      <span>${escapeHtml(meta.name)}</span>
      <span>${formatBytes(meta.size)}</span>
      <span class="badge">${escapeHtml(meta.type)}</span>
    </div>
    <div class="url-box">
      <input type="text" id="file-url" value="${escapeHtml(fileUrl)}" readonly />
      <button type="button" class="btn btn-primary" id="copy">Copy</button>
    </div>
    <p class="meta">Expires in ${hours} hour${hours === 1 ? "" : "s"} · ${formatUtc(meta.expires_at)}</p>
    <div class="actions">
      <a href="${escapeHtml(fileUrl)}" class="btn btn-secondary">Open file</a>
      <a href="/#upload" class="btn btn-secondary">Upload another</a>
    </div>
    <script>
      const u = document.getElementById('file-url');
      u.addEventListener('focus', () => u.select());
      document.getElementById('copy').addEventListener('click', async (e) => {
        try { await navigator.clipboard.writeText(u.value); } catch { u.select(); document.execCommand('copy'); }
        e.target.textContent = 'Copied!';
        setTimeout(() => { e.target.textContent = 'Copy'; }, 1500);
      });
    </script>
  `;
  return layout("File uploaded", body, { url: fileUrl, description: `${meta.name} (${formatBytes(meta.size)})` });
}

async function handleUpload(request: Request, env: Env, url: URL): Promise<Response> {
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
  if (!(await checkRateLimit(env, ip))) {
    return new Response("Rate limit exceeded — max 10 uploads per minute", {
      status: 429,
      headers: { "Retry-After": "60" },
    });
  }

  // Reject obviously oversized bodies before buffering them (allow slack for multipart overhead)
  const contentLength = Number(request.headers.get("Content-Length") ?? "0");
  if (contentLength > MAX_FILE_BYTES + 64 * 1024) {
    return new Response(`File too large (max ${formatBytes(MAX_FILE_BYTES)})`, { status: 413 });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return new Response("Expected multipart/form-data with a 'file' field", { status: 400 });
  }

  const file = form.get("file") as unknown as File | string | null;
  if (file === null || typeof file === "string" || file.size === 0) {
    return new Response("File is required", { status: 400 });
  }
  if (file.size > MAX_FILE_BYTES) {
    return new Response(`File too large (max ${formatBytes(MAX_FILE_BYTES)})`, { status: 413 });
  }

  const expireRaw = form.get("expire");
  const hours = expireRaw === null || expireRaw === "" ? DEFAULT_EXPIRY_HOURS : Number(expireRaw);
  if (!EXPIRY_HOURS.includes(hours)) {
    return new Response(`Invalid expire — must be one of ${EXPIRY_HOURS.join(", ")} (hours)`, { status: 400 });
  }

  const rawType = (file.type || "").toLowerCase().trim();
  const type = /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(rawType) ? rawType : "application/octet-stream";
  const name = (file.name || "file").replace(/[\r\n"\\/]/g, "_").slice(0, 200);
  const now = Date.now();
  const meta: FileMeta = {
    name,
    type,
    size: file.size,
    created_at: now,
    expires_at: now + hours * 3600 * 1000,
  };

  const id = generateId();
  await env.PASTES.put(`f:${id}`, await file.arrayBuffer(), {
    expirationTtl: hours * 3600,
    metadata: meta,
  });

  const fileUrl = `${url.origin}/f/${id}${fileExt(name)}`;
  if ((request.headers.get("Accept") ?? "") === "text/plain") {
    return new Response(fileUrl + "\n", { headers: { "Content-Type": "text/plain" } });
  }
  return uploadedPage(fileUrl, meta, hours);
}

async function serveFile(id: string, env: Env): Promise<Response> {
  const { value, metadata } = await env.PASTES.getWithMetadata<FileMeta>(`f:${id}`, "arrayBuffer");
  if (!value || !metadata) return new Response("Not found (or expired)", { status: 404 });

  const disposition = isInlineSafe(metadata.type) ? "inline" : "attachment";
  const asciiName = metadata.name.replace(/[^\x20-\x7e]/g, "_");
  const maxAge = Math.max(0, Math.floor((metadata.expires_at - Date.now()) / 1000));

  return new Response(value, {
    headers: {
      "Content-Type": metadata.type,
      "Content-Disposition": `${disposition}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(metadata.name)}`,
      "Cache-Control": `public, max-age=${maxAge}`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox",
      "Expires": new Date(metadata.expires_at).toUTCString(),
    },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if ((request.method === "GET" || request.method === "HEAD") && path === "/") {
      return homePage();
    }

    if (request.method === "POST" && path === "/") {
      const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
      const allowed = await checkRateLimit(env, ip);
      if (!allowed) {
        return new Response("Rate limit exceeded — max 10 pastes per minute", {
          status: 429,
          headers: { "Retry-After": "60" },
        });
      }

      const form = await request.formData();
      const content = (form.get("content") as string | null)?.trim() ?? "";
      const title = ((form.get("title") as string | null) ?? "").trim().slice(0, 200);
      const syntax = (form.get("syntax") as string | null) === "markdown" ? "markdown" : "text";

      if (!content) {
        return new Response("Content is required", { status: 400 });
      }
      if (content.length > 500_000) {
        return new Response("Paste too large (max 500 KB)", { status: 413 });
      }

      const id = generateId();
      const paste: Paste = { content, title, syntax, created_at: Date.now() };
      await env.PASTES.put(id, JSON.stringify(paste), { expirationTtl: 60 * 60 * 24 * 365 });

      const pasteUrl = `${url.origin}/${id}`;
      const accept = request.headers.get("Accept") ?? "";
      if (accept === "text/plain") {
        return new Response(pasteUrl + "\n", { headers: { "Content-Type": "text/plain" } });
      }
      return Response.redirect(pasteUrl, 303);
    }

    if (request.method === "POST" && path === "/upload") {
      return handleUpload(request, env, url);
    }

    // GET|HEAD /f/:id(.ext)
    const fileMatch = path.match(/^\/f\/([A-Za-z0-9]{6,12})(?:\.[A-Za-z0-9]{1,10})?$/);
    if (fileMatch && (request.method === "GET" || request.method === "HEAD")) {
      return serveFile(fileMatch[1], env);
    }

    // GET /:id/raw
    const rawMatch = path.match(/^\/([A-Za-z0-9]{6,12})\/raw$/);
    if (rawMatch) {
      const id = rawMatch[1];
      const raw = await env.PASTES.get(id);
      if (!raw) return new Response("Not found", { status: 404 });
      const paste: Paste = JSON.parse(raw);
      return viewPaste(id, paste, "raw", url);
    }

    // GET /:id
    const idMatch = path.match(/^\/([A-Za-z0-9]{6,12})$/);
    if (idMatch) {
      const id = idMatch[1];
      const raw = await env.PASTES.get(id);
      if (!raw) return new Response("Not found", { status: 404 });
      const paste: Paste = JSON.parse(raw);
      const viewParam = url.searchParams.get("view");
      const mode = viewParam === "markdown" ? "markdown" : paste.syntax === "markdown" ? "markdown" : "text";
      return viewPaste(id, paste, mode as "text" | "markdown", url);
    }

    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
