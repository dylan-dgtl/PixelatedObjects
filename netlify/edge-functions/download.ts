import { readDeliverable } from "../../src/server/blobs-download";
import { downloadErrorDocument, downloadResponse } from "../../src/server/download";

// Serverless Functions cap a streamed response at 20 MB and stop after 60 seconds.
// Edge Functions do not publish a response-body cap. This file does not import
// @netlify/blobs: that package fails the edge bundler. The runtime injects
// NETLIFY_BLOBS_CONTEXT, and the zip is streamed from that edge URL.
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
        const globalContext = (globalThis as { netlifyBlobsContext?: unknown }).netlifyBlobsContext;
        const raw = typeof globalContext === "string" && globalContext ? globalContext : Netlify.env.get("NETLIFY_BLOBS_CONTEXT");
        return readDeliverable(raw, key);
      },
    });
    if (acceptsHtml && response.status >= 400) {
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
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

export const config = {
  path: "/api/download",
  method: "GET" as const,
};
