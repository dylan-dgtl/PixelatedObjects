import type { Config } from "@netlify/functions";
import { getProduct } from "../../src/server/catalog";
import { claimErrorResponse, claimFree } from "../../src/server/claim";
import { isAllowedOrigin, json, resolveSiteUrl } from "../../src/server/checkout";
import { readEnv } from "../../src/server/env";
import { recordFreeLead } from "./_shared/orders";

export default async (req: Request, context: { site?: { url?: string } }) => {
  if (req.method !== "POST") return json(405, { error: "Method not allowed." });
  if (!isAllowedOrigin(req)) return json(403, { error: "Cross-origin requests are not allowed." });
  const secret = readEnv("DOWNLOAD_SIGNING_SECRET");
  if (!secret) return json(500, { error: "Downloads are not configured." });

  const contentType = req.headers.get("content-type") || "";
  const wantsHtml = !contentType.includes("application/json");
  let handle = "";
  let email = "";
  let honeypot = "";
  if (wantsHtml) {
    const form = await req.formData();
    handle = String(form.get("handle") || "");
    email = String(form.get("email") || "");
    honeypot = String(form.get("bot-field") || "");
  } else {
    const body = (await req.json().catch(() => null)) as { handle?: unknown; email?: unknown; honeypot?: unknown } | null;
    handle = String(body?.handle || "");
    email = String(body?.email || "");
    honeypot = String(body?.honeypot || "");
  }

  const result = await claimFree(
    { handle, email, honeypot },
    {
      getProduct,
      secret,
      siteUrl: resolveSiteUrl(req, readEnv("SITE_URL"), context.site?.url),
      webhookUrl: readEnv("ORDER_EMAIL_WEBHOOK_URL"),
      emailFrom: readEnv("ORDER_EMAIL_FROM"),
      recordLead: recordFreeLead,
    },
  );

  if (!result.ok) return claimErrorResponse(result.status, result.error, wantsHtml);
  if (wantsHtml) return Response.redirect(result.readyUrl, 303);
  return json(200, { url: result.url, readyUrl: result.readyUrl, expiresAt: result.expiresAt, title: result.title });
};

export const config: Config = {
  path: "/api/claim-free",
  method: "POST",
};
