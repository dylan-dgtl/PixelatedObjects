import { getStore } from "@netlify/blobs";
import type { Config } from "@netlify/edge-functions";
import { downloadErrorDocument, downloadResponse } from "../../src/server/download";

// Serverless Functions cap a streamed response at 20 MB and stop after 60 seconds.
// Edge Functions do not publish a response-body cap. Waiting on this stream does not
// count toward the 50 ms CPU limit, and the body is the blob stream, not a buffer.
export default async (req: Request) => {
  if (req.method !== "GET") return new Response("Method not allowed.", { status: 405 });
  const secret = Netlify.env.get("DOWNLOAD_SIGNING_SECRET");
  if (!secret) return downloadErrorDocument("Downloads are not configured.", 500);
  const token = new URL(req.url).searchParams.get("token");
  const acceptsHtml = (req.headers.get("accept") || "").includes("text/html");
  try {
    const response = await downloadResponse(token, {
      secret,
      getBlob: async (key) => {
        const store = getStore("deliverables");
        const result = await store.getWithMetadata(key, { type: "stream" });
        if (!result || !result.data) return null;
        const metadata = result.metadata || {};
        const bytes = Number(metadata.bytes || 0);
        const filename = typeof metadata.filename === "string" ? metadata.filename : undefined;
        return { stream: result.data as ReadableStream, bytes, filename };
      },
    });
    if (acceptsHtml && response.status >= 400) {
      const payload = (await response.clone().json().catch(() => null)) as { error?: string } | null;
      return downloadErrorDocument(payload?.error || "Download unavailable.", response.status);
    }
    return response;
  } catch {
    console.error(JSON.stringify({ event: "blob_read_failed" }));
    return acceptsHtml
      ? downloadErrorDocument("The file library is not available right now.", 503)
      : new Response(JSON.stringify({ error: "The file library is not available right now." }), {
          status: 503,
          headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, no-store" },
        });
  }
};

export const config: Config = {
  path: "/api/download",
  method: "GET",
};
