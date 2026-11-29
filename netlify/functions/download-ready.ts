import type { Config } from "@netlify/functions";
import { readyPage } from "../../src/server/download-page";
import { readEnv } from "../../src/server/env";

export default async (req: Request) => {
  if (req.method !== "GET") {
    return new Response("Method not allowed.", { status: 405 });
  }
  const secret = readEnv("DOWNLOAD_SIGNING_SECRET");
  if (!secret) {
    return new Response("Downloads are not configured.", { status: 500, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
  const token = new URL(req.url).searchParams.get("token");
  const page = readyPage(token, secret);
  return new Response(page.html, {
    status: page.status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex",
      "referrer-policy": "no-referrer",
    },
  });
};

export const config: Config = {
  path: "/downloads/ready",
  method: "GET",
};
