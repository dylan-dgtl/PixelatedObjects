import { getStore } from "@netlify/blobs";
import type { Config } from "@netlify/functions";
import { json } from "../../src/server/checkout";
import { downloadResponse } from "../../src/server/download";
import { readEnv } from "../../src/server/env";

export default async (req: Request) => {
  if (req.method !== "GET") return json(405, { error: "Method not allowed." });
  const secret = readEnv("DOWNLOAD_SIGNING_SECRET");
  if (!secret) return json(500, { error: "Downloads are not configured." });
  const token = new URL(req.url).searchParams.get("token");
  try {
    const response = await downloadResponse(token, {
      secret,
      getBlob: async (key) => {
        const store = getStore({ name: "deliverables", consistency: "strong" });
        const result = await store.getWithMetadata(key, { type: "stream" });
        if (!result || !result.data) return null;
        const metadata = result.metadata || {};
        const bytes = Number(metadata.bytes || 0);
        const filename = typeof metadata.filename === "string" ? metadata.filename : undefined;
        return { stream: result.data as ReadableStream, bytes, filename };
      },
    });
    const acceptsHtml = (req.headers.get("accept") || "").includes("text/html");
    if (acceptsHtml && response.status >= 400) {
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      const message = payload?.error || "Download unavailable.";
      return new Response(
        `<!doctype html><html lang="en"><meta charset="utf-8"><title>Download</title><body style="font-family:system-ui;background:#0e0e0c;color:#f4f1ea;padding:2rem"><p>${message.replace(/[&<>]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[char] || char)}</p><p><a style="color:#f4f1ea" href="mailto:hello@elevatedm.ca">Email us</a></p></body></html>`,
        { status: response.status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
      );
    }
    return response;
  } catch {
    console.error(JSON.stringify({ event: "blob_read_failed" }));
    return json(503, { error: "The file library is not available right now." });
  }
};

export const config: Config = {
  path: "/api/download",
  method: "GET",
};
