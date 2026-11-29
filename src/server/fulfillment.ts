import { getProduct, type CatalogProduct } from "./catalog";
import { downloadEmailText, sendDownloadEmail, type DownloadLink } from "./email";
import { EMAIL_TTL_SECONDS, SUCCESS_TTL_SECONDS, buildDownloadLink } from "./signing";

export type SessionLike = {
  id: string;
  payment_status?: string | null;
  amount_total?: number | null;
  currency?: string | null;
  customer_email?: string | null;
  customer_details?: { email?: string | null } | null;
  metadata?: { handle?: string | null } | null;
  client_reference_id?: string | null;
};

export type OrderInput = {
  stripeSessionId: string | null;
  email: string;
  handles: string[];
  amountCents: number;
  currency: string;
  paymentStatus: string;
  source: "stripe" | "free";
};

export const FULFILLMENT_EVENTS = new Set([
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
]);

export function sessionHandle(session: SessionLike): string | null {
  return session.metadata?.handle || session.client_reference_id || null;
}

export function sessionEmail(session: SessionLike): string {
  return session.customer_details?.email || session.customer_email || "";
}

/** Paid covers a captured payment. no_payment_required covers a 100% promotion code. */
export function isFulfillable(session: { payment_status?: string | null }): boolean {
  return session.payment_status === "paid" || session.payment_status === "no_payment_required";
}

export function shouldSendDownloadEmail(input: {
  paymentStatus: string;
  emailStatus?: string | null;
}): boolean {
  if (!isFulfillable({ payment_status: input.paymentStatus })) return false;
  if (input.emailStatus === "sent" || input.emailStatus === "skipped") return false;
  return true;
}

const SESSION_ID = /^cs_(test|live)_[A-Za-z0-9]+$/;

export function checkoutSessionResult(
  sessionId: string | null,
  session: SessionLike | null,
  deps: {
    siteUrl: string;
    secret: string;
    now?: number;
    getProduct?: (handle: string) => CatalogProduct | undefined;
  },
): { status: number; body: Record<string, unknown> } {
  if (!sessionId || !SESSION_ID.test(sessionId)) {
    return { status: 400, body: { error: "Missing or invalid Checkout session." } };
  }
  if (!session || session.id !== sessionId) return { status: 404, body: { error: "Checkout session not found." } };
  if (session.payment_status !== "paid" && session.payment_status !== "no_payment_required") {
    return {
      status: 402,
      body: { paid: false, payment_status: session.payment_status || "unpaid" },
    };
  }
  const lookup = deps.getProduct || getProduct;
  const handle = sessionHandle(session);
  const product = handle ? lookup(handle) : undefined;
  if (!product) return { status: 500, body: { error: "This payment is not tied to a known pack." } };
  const link = buildDownloadLink({
    product,
    secret: deps.secret,
    siteUrl: deps.siteUrl,
    ttlSeconds: SUCCESS_TTL_SECONDS,
    now: deps.now,
  });
  return {
    status: 200,
    body: {
      paid: true,
      payment_status: session.payment_status,
      email: sessionEmail(session),
      downloads: [
        {
          handle: product.handle,
          title: product.title,
          filename: product.filename,
          url: link.url,
          readyUrl: link.readyUrl,
          expiresAt: link.expiresAt,
        },
      ],
    },
  };
}

export async function fulfillCheckoutEvent(
  event: { type: string; data: { object: SessionLike } },
  deps: {
    siteUrl: string;
    secret: string;
    now?: number;
    webhookUrl?: string;
    emailFrom?: string;
    getProduct?: (handle: string) => CatalogProduct | undefined;
    recordOrder: (order: OrderInput) => Promise<{ shouldEmail: boolean }>;
    markEmailStatus: (stripeSessionId: string, status: "sent" | "skipped" | "failed") => Promise<void>;
    sendEmail?: typeof sendDownloadEmail;
  },
): Promise<{ status: number; body: Record<string, unknown> }> {
  if (!FULFILLMENT_EVENTS.has(event.type)) {
    return { status: 200, body: { received: true, ignored: event.type } };
  }
  const session = event.data.object;
  const lookup = deps.getProduct || getProduct;
  const handle = sessionHandle(session);
  const email = sessionEmail(session);
  const product = handle ? lookup(handle) : undefined;

  if (event.type === "checkout.session.async_payment_failed") {
    await deps.recordOrder({
      stripeSessionId: session.id,
      email,
      handles: handle ? [handle] : [],
      amountCents: session.amount_total ?? 0,
      currency: session.currency || "cad",
      paymentStatus: "failed",
      source: "stripe",
    });
    return { status: 200, body: { received: true, fulfilled: false, reason: "payment_failed" } };
  }

  if (!product) return { status: 500, body: { error: "Checkout session is missing a known pack." } };

  const paymentStatus = session.payment_status || "unpaid";
  const saved = await deps.recordOrder({
    stripeSessionId: session.id,
    email,
    handles: [product.handle],
    amountCents: session.amount_total ?? product.priceCents,
    currency: session.currency || "cad",
    paymentStatus,
    source: "stripe",
  });

  if (!isFulfillable(session)) {
    return { status: 200, body: { received: true, fulfilled: false, reason: "unpaid" } };
  }
  if (!saved.shouldEmail) {
    return { status: 200, body: { received: true, fulfilled: true, duplicate: true } };
  }

  const link = buildDownloadLink({
    product,
    secret: deps.secret,
    siteUrl: deps.siteUrl,
    ttlSeconds: EMAIL_TTL_SECONDS,
    now: deps.now,
  });
  const download: DownloadLink = {
    handle: product.handle,
    title: product.title,
    filename: product.filename,
    url: link.url,
    expiresAt: link.expiresAt,
  };
  const send = deps.sendEmail || sendDownloadEmail;
  try {
    const result = await send(
      {
        to: email,
        subject: `Your ${product.title} download`,
        text: downloadEmailText([download]),
        downloadUrls: [download],
      },
      deps.webhookUrl,
      deps.emailFrom,
    );
    await deps.markEmailStatus(session.id, result.sent ? "sent" : "skipped");
    return { status: 200, body: { received: true, fulfilled: true, emailed: result.sent } };
  } catch (error) {
    await deps.markEmailStatus(session.id, "failed");
    throw error;
  }
}
