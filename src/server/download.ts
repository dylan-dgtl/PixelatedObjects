import { json } from "./checkout";
import { TokenError, verifyDownloadToken } from "./signing";

export function contentDisposition(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7E]/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

export function downloadErrorDocument(message: string, status: number): Response {
  const safe = message.replace(/[&<>]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[char] || char);
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Download</title><body style="margin:0;min-height:100vh;background:#0e0e0c;color:#f4f1ea;font-family:system-ui;padding:2rem"><p>${safe}</p><p><a style="color:#f4f1ea" href="/shop">Back to the shop</a></p></body></html>`,
    {
      status,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "private, no-store",
        "x-robots-tag": "noindex",
      },
    },
  );
}

export async function downloadResponse(
  token: string | null,
  deps: {
    secret: string;
    now?: number;
    getBlob: (key: string) => Promise<{ stream: ReadableStream | null; bytes?: number; filename?: string } | null>;
  },
): Promise<Response> {
  if (!token) return json(400, { error: "Missing download token." });
  let claims;
  try {
    claims = verifyDownloadToken(token, deps.secret, deps.now === undefined ? undefined : Math.floor(deps.now / 1000));
  } catch (error) {
    const expired = error instanceof TokenError && error.message === "expired";
    return json(401, { error: expired ? "This download link has expired." : "This download link is not valid." });
  }
  const blob = await deps.getBlob(claims.key);
  if (!blob?.stream) return json(404, { error: "That file is not in the library yet." });
  const bytes = Number(blob.bytes || 0);
  const headers: Record<string, string> = {
    "content-type": "application/zip",
    "content-disposition": contentDisposition(blob.filename || claims.filename || `${claims.handle}.zip`),
    "cache-control": "private, no-store, no-transform",
    "x-content-type-options": "nosniff",
    "x-robots-tag": "noindex",
  };
  if (bytes > 0) headers["content-length"] = String(bytes);
  return new Response(blob.stream, { status: 200, headers });
}
