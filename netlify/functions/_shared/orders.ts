import { eq } from "drizzle-orm";
import { getDb } from "../../../db/index";
import { orders } from "../../../db/schema";
import { readEnv } from "../../../src/server/env";
import { shouldSendDownloadEmail, type OrderInput } from "../../../src/server/fulfillment";

function canUseDatabase(): boolean {
  const context = readEnv("CONTEXT");
  const hosted = context === "production" || context === "deploy-preview" || context === "branch-deploy";
  return hosted || Boolean(readEnv("NETLIFY_DB_URL"));
}

export async function recordStripeOrder(order: OrderInput): Promise<{ shouldEmail: boolean }> {
  if (!order.stripeSessionId) throw new Error("Stripe orders need a session id");
  if (!canUseDatabase()) {
    console.log(
      JSON.stringify({
        event: "order_recorded_local",
        stripeSessionId: order.stripeSessionId,
        handles: order.handles,
        paymentStatus: order.paymentStatus,
        source: order.source,
      }),
    );
    return { shouldEmail: shouldSendDownloadEmail({ paymentStatus: order.paymentStatus }) };
  }

  const db = getDb();
  const [existing] = await db.select().from(orders).where(eq(orders.stripeSessionId, order.stripeSessionId)).limit(1);
  if (!existing) {
    await db.insert(orders).values({
      stripeSessionId: order.stripeSessionId,
      email: order.email || "unknown",
      handles: JSON.stringify(order.handles),
      amountCents: order.amountCents,
      currency: order.currency,
      paymentStatus: order.paymentStatus,
      source: order.source,
      emailStatus: "pending",
    });
    return { shouldEmail: shouldSendDownloadEmail({ paymentStatus: order.paymentStatus }) };
  }

  const shouldEmail = shouldSendDownloadEmail({
    paymentStatus: order.paymentStatus,
    emailStatus: existing.emailStatus,
  });
  await db
    .update(orders)
    .set({
      paymentStatus: order.paymentStatus,
      amountCents: order.amountCents,
      email: order.email || existing.email,
      currency: order.currency,
    })
    .where(eq(orders.id, existing.id));
  return { shouldEmail };
}

export async function markEmailStatus(stripeSessionId: string, emailStatus: "sent" | "skipped" | "failed"): Promise<void> {
  if (!canUseDatabase()) {
    console.log(JSON.stringify({ event: "email_status_local", stripeSessionId, emailStatus }));
    return;
  }
  const db = getDb();
  await db.update(orders).set({ emailStatus }).where(eq(orders.stripeSessionId, stripeSessionId));
}

export async function recordFreeLead(lead: { email: string; handle: string }): Promise<void> {
  if (!canUseDatabase()) {
    console.log(JSON.stringify({ event: "free_lead_local", handle: lead.handle }));
    return;
  }
  const db = getDb();
  await db.insert(orders).values({
    stripeSessionId: null,
    email: lead.email,
    handles: JSON.stringify([lead.handle]),
    amountCents: 0,
    currency: "cad",
    paymentStatus: "free",
    source: "free",
    emailStatus: "pending",
  });
}
