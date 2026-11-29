import type { Config } from "@netlify/functions";
import { json, resolveSiteUrl } from "../../src/server/checkout";
import { readEnv } from "../../src/server/env";
import { checkoutSessionResult, type SessionLike } from "../../src/server/fulfillment";
import { stripeClient } from "./_shared/stripe";

export default async (req: Request, context: { site?: { url?: string } }) => {
  if (req.method !== "GET") return json(405, { error: "Method not allowed." });
  const sessionId = new URL(req.url).searchParams.get("session_id");
  const secret = readEnv("DOWNLOAD_SIGNING_SECRET");
  if (!secret) return json(500, { error: "Downloads are not configured." });
  if (!sessionId) return json(400, { error: "Missing or invalid Checkout session." });

  let session: SessionLike | null = null;
  try {
    const stripe = stripeClient();
    const retrieved = await stripe.checkout.sessions.retrieve(sessionId);
    session = {
      id: retrieved.id,
      payment_status: retrieved.payment_status,
      amount_total: retrieved.amount_total,
      currency: retrieved.currency,
      customer_email: retrieved.customer_email,
      customer_details: retrieved.customer_details ? { email: retrieved.customer_details.email } : null,
      metadata: retrieved.metadata,
      client_reference_id: retrieved.client_reference_id,
    };
  } catch (error) {
    const type = error && typeof error === "object" && "type" in error ? String((error as { type?: unknown }).type) : "error";
    if (type === "StripeInvalidRequestError") return json(404, { error: "Checkout session not found." });
    console.error(JSON.stringify({ event: "checkout_session_retrieve_failed", type }));
    return json(502, { error: "Could not confirm the payment." });
  }

  const result = checkoutSessionResult(sessionId, session, {
    siteUrl: resolveSiteUrl(req, readEnv("SITE_URL"), context.site?.url),
    secret,
  });
  return json(result.status, result.body);
};

export const config: Config = {
  path: "/api/checkout-session",
  method: "GET",
};
