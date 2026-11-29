import { json } from "./checkout";
import { TokenError, verifyDownloadToken } from "./signing";

export const MAX_STREAM_BYTES = 18 * 1024 * 1024;

export function contentDisposition(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7E]/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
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
  if (bytes > MAX_STREAM_BYTES) {
    return json(413, {
      error: "This pack is larger than the site can deliver in one download. Email hello@elevatedm.ca and we will send it.",
    });
  }
  const headers: Record<string, string> = {
    "content-type": "application/zip",
    "content-disposition": contentDisposition(blob.filename || claims.filename || `${claims.handle}.zip`),
    "cache-control": "private, no-store",
    "x-content-type-options": "nosniff",
    "x-robots-tag": "noindex",
  };
  if (bytes > 0) headers["content-length"] = String(bytes);
  return new Response(blob.stream, { status: 200, headers });
}
