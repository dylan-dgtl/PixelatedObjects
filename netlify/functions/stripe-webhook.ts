import type { Config } from "@netlify/functions";
import { json, resolveSiteUrl } from "../../src/server/checkout";
import { readEnv } from "../../src/server/env";
import { fulfillCheckoutEvent, type SessionLike } from "../../src/server/fulfillment";
import { markEmailStatus, recordStripeOrder } from "./_shared/orders";
import { stripeClient } from "./_shared/stripe";

export default async (req: Request, context: { site?: { url?: string } }) => {
  if (req.method !== "POST") return json(405, { error: "Method not allowed." });
  const secret = readEnv("STRIPE_WEBHOOK_SECRET");
  const signingSecret = readEnv("DOWNLOAD_SIGNING_SECRET");
  if (!secret || !signingSecret) return json(500, { error: "Webhook is not configured." });

  const signature = req.headers.get("stripe-signature");
  if (!signature) return json(400, { error: "Missing Stripe signature." });
  const payload = await req.text();

  let event;
  try {
    event = stripeClient().webhooks.constructEvent(payload, signature, secret);
  } catch (error) {
    if (error instanceof Error && error.message.includes("STRIPE_SECRET_KEY")) {
      return json(500, { error: "Webhook is not configured." });
    }
    return json(400, { error: "Invalid Stripe signature." });
  }

  const session = event.data.object as SessionLike;
  try {
    const result = await fulfillCheckoutEvent(
      { type: event.type, data: { object: session } },
      {
        siteUrl: resolveSiteUrl(req, readEnv("SITE_URL"), context.site?.url),
        secret: signingSecret,
        webhookUrl: readEnv("ORDER_EMAIL_WEBHOOK_URL"),
        emailFrom: readEnv("ORDER_EMAIL_FROM"),
        recordOrder: recordStripeOrder,
        markEmailStatus,
      },
    );
    return json(result.status, result.body);
  } catch {
    console.error(JSON.stringify({ event: "webhook_fulfillment_failed", type: event.type }));
    return json(500, { error: "Could not record the order." });
  }
};

export const config: Config = {
  path: "/api/stripe-webhook",
  method: "POST",
};
