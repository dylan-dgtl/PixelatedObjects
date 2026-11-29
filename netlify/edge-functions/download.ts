import { readDeliverable } from "../../src/server/blobs-download.ts";

// Serverless Functions cap a streamed response at 20 MB and stop after 60 seconds.
// This Edge Function streams the zip from the Blobs edge URL. It imports one
// extensioned module and does not import @netlify/blobs, which the edge bundler rejects.
type DownloadClaims = {
  key: string;
  handle: string;
  filename: string;
  exp: number;
};

export default async (req: Request) => {
  if (req.method !== "GET") return new Response("Method not allowed.", { status: 405 });
  const secret = Netlify.env.get("DOWNLOAD_SIGNING_SECRET");
  if (!secret) return errorDocument("Downloads are not configured.", 500);
  const token = new URL(req.url).searchParams.get("token");
  const acceptsHtml = (req.headers.get("accept") || "").includes("text/html");
  try {
    const response = await edgeDownload(token, secret, blobsContextRaw());
    if (acceptsHtml && response.status >= 400) {
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      return errorDocument(payload?.error || "Download unavailable.", response.status);
    }
    return response;
  } catch {
    console.error(JSON.stringify({ event: "blob_read_failed" }));
    return acceptsHtml
      ? errorDocument("The file library is not available right now.", 503)
      : json(503, { error: "The file library is not available right now." });
  }
};

export async function edgeDownload(token: string | null, secret: string, contextRaw: string | undefined, fetchImpl?: typeof fetch): Promise<Response> {
  if (!token) return json(400, { error: "Missing download token." });
  let claims: DownloadClaims;
  try {
    claims = await verifyToken(token, secret);
  } catch (error) {
    const expired = error instanceof Error && error.message === "expired";
    return json(401, { error: expired ? "This download link has expired." : "This download link is not valid." });
  }
  const blob = await readDeliverable(contextRaw, claims.key, fetchImpl);
  if (!blob?.stream) return json(404, { error: "That file is not in the library yet." });
  const headers: Record<string, string> = {
    "content-type": "application/zip",
    "content-disposition": contentDisposition(claims.filename || `${claims.handle}.zip`),
    "cache-control": "private, no-store, no-transform",
    "x-content-type-options": "nosniff",
    "x-robots-tag": "noindex",
  };
  if (blob.bytes && blob.bytes > 0) headers["content-length"] = String(blob.bytes);
  return new Response(blob.stream, { status: 200, headers });
}

export async function verifyToken(token: string, secret: string, nowSec = Math.floor(Date.now() / 1000)): Promise<DownloadClaims> {
  if (!secret) throw new Error("invalid");
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) throw new Error("invalid");
  const [payload, signature] = parts;
  const expected = await hmacBase64Url(secret, payload);
  if (!fixedEqual(signature, expected)) throw new Error("invalid");
  let claims: DownloadClaims;
  try {
    claims = JSON.parse(decodeBase64Url(payload)) as DownloadClaims;
  } catch {
    throw new Error("invalid");
  }
  if (!claims || typeof claims.exp !== "number" || typeof claims.key !== "string" || typeof claims.handle !== "string") {
    throw new Error("invalid");
  }
  if (claims.key.includes("..") || claims.key.startsWith("/")) throw new Error("invalid");
  if (claims.exp < nowSec) throw new Error("expired");
  return claims;
}

async function hmacBase64Url(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return base64Url(new Uint8Array(signature));
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function decodeBase64Url(value: string): string {
  const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
  const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), "=");
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function fixedEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let mismatch = 0;
  for (let index = 0; index < left.length; index += 1) mismatch |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return mismatch === 0;
}

function contentDisposition(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7E]/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

function blobsContextRaw(): string | undefined {
  const globalContext = (globalThis as { netlifyBlobsContext?: unknown }).netlifyBlobsContext;
  if (typeof globalContext === "string" && globalContext) return globalContext;
  return Netlify.env.get("NETLIFY_BLOBS_CONTEXT");
}

function json(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, no-store", "x-robots-tag": "noindex" },
  });
}

function errorDocument(message: string, status: number): Response {
  const safe = message.replace(/[&<>]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[char] || char);
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><title>Download</title><body style="margin:0;background:#0e0e0c;color:#f4f1ea;font-family:system-ui;padding:2rem"><p>${safe}</p><p><a style="color:#f4f1ea" href="/shop">Back to the shop</a></p></body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store", "x-robots-tag": "noindex" } },
  );
}

export const config = {
  path: "/api/download",
  method: "GET" as const,
};
