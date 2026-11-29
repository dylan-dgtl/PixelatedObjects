import { getProduct } from "./catalog";
import { formatBytes, formatCad } from "./money";
import { escapeHtml } from "./claim";
import { TokenError, verifyDownloadToken } from "./signing";
import { MAX_STREAM_BYTES } from "./download";

export function readyPage(token: string | null, secret: string, now = Date.now()): { status: number; html: string } {
  if (!token) return { status: 400, html: shell("Missing download link.", "<p>This page needs a download token.</p>") };
  try {
    const claims = verifyDownloadToken(token, secret, Math.floor(now / 1000));
    const product = getProduct(claims.handle);
    const title = product?.title || claims.handle;
    const filename = claims.filename || product?.filename || "wallpaper-pack.zip";
    const price = product ? formatCad(product.priceCents) : "";
    const size = product?.bytes ? formatBytes(product.bytes) : "";
    const oversized = (product?.bytes || 0) > MAX_STREAM_BYTES;
    const downloadUrl = `/api/download?token=${encodeURIComponent(token)}`;
    const sizeNote = oversized
      ? `<p class="fine">This archive is large. If the download does not start, email <a href="mailto:hello@elevatedm.ca">hello@elevatedm.ca</a> and we will send the file.</p>`
      : "";
    const body = `<p class="eyebrow">Download ready</p><h1>${escapeHtml(title)}</h1><p class="meta">${escapeHtml([price, size, filename].filter(Boolean).join(" · "))}</p><p><a class="button" href="${escapeHtml(downloadUrl)}">Download zip</a></p><p class="fine">This link expires ${escapeHtml(new Date(claims.exp * 1000).toUTCString())}. Personal use only.</p>${sizeNote}`;
    return { status: 200, html: shell(title, body) };
  } catch (error) {
    const expired = error instanceof TokenError && error.message === "expired";
    const message = expired ? "This download link has expired." : "This download link is not valid.";
    return { status: 401, html: shell("Download", `<h1>${escapeHtml(message)}</h1><p><a href="/shop">Back to the shop</a></p>`) };
  }
}

function shell(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <title>${escapeHtml(title)} | Pixelated Objects</title>
  <style>
    :root { color-scheme: dark; }
    body { margin: 0; min-height: 100vh; background: #0e0e0c; color: #f4f1ea; font-family: Georgia, "Iowan Old Style", serif; display: grid; place-items: center; padding: 2rem; }
    main { width: min(100%, 36rem); }
    a { color: inherit; }
    .eyebrow { letter-spacing: 0.14em; text-transform: uppercase; font-family: system-ui, sans-serif; font-size: 0.78rem; color: #b7b2a8; }
    h1 { font-weight: 400; font-size: clamp(2.2rem, 5vw, 3.4rem); line-height: 1.05; margin: 0.4rem 0 1rem; }
    .meta, .fine, p { font-family: system-ui, sans-serif; line-height: 1.5; }
    .fine { color: #b7b2a8; }
    .button { display: inline-block; margin: 0.5rem 0 1rem; background: #f4f1ea; color: #0e0e0c; text-decoration: none; padding: 0.9rem 1.2rem; border-radius: 999px; font-family: system-ui, sans-serif; }
  </style>
</head>
<body><main>${body}<p><a href="/">Pixelated Objects</a></p></main></body>
</html>`;
}
