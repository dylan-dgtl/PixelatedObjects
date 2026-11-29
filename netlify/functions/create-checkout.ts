import type { Config } from "@netlify/functions";
import { getProduct } from "../../src/server/catalog";
import { claimErrorResponse } from "../../src/server/claim";
import { createCheckout, isAllowedOrigin, json, resolveSiteUrl } from "../../src/server/checkout";
import { readEnv } from "../../src/server/env";
import { stripeClient } from "./_shared/stripe";

export default async (req: Request, context: { site?: { url?: string } }) => {
  if (req.method !== "POST") return json(405, { error: "Method not allowed." });
  if (!isAllowedOrigin(req)) return json(403, { error: "Cross-origin checkout is not allowed." });

  const contentType = req.headers.get("content-type") || "";
  const wantsHtml = !contentType.includes("application/json");
  let handle = "";
  if (wantsHtml) {
    const form = await req.formData();
    handle = String(form.get("handle") || "");
  } else {
    const body = (await req.json().catch(() => null)) as { handle?: unknown } | null;
    handle = String(body?.handle || "");
  }

  const siteUrl = resolveSiteUrl(req, readEnv("SITE_URL"), context.site?.url);
  const result = await createCheckout(
    { handle },
    {
      getProduct,
      siteUrl,
      createSession: async (params) => {
        const stripe = stripeClient();
        const session = await stripe.checkout.sessions.create(params);
        return { url: session.url };
      },
    },
  );

  if (!result.ok) {
    if (wantsHtml) return claimErrorResponse(result.status, result.error, true);
    return json(result.status, { error: result.error });
  }
  if (wantsHtml) return Response.redirect(result.url, 303);
  return json(200, { url: result.url });
};

export const config: Config = {
  path: "/api/checkout",
  method: "POST",
};
