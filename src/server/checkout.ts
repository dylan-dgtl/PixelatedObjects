import type Stripe from "stripe";
import type { CatalogProduct } from "./catalog";

export const INTEGRATION_IDENTIFIER = "pixelated-objects-checkout-krmvnwqp";

export class HttpError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "HttpError";
    this.status = status;
  }
}

export function json(status: number, payload: unknown, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex",
      ...extraHeaders,
    },
  });
}

export function buildCheckoutSessionParams(product: CatalogProduct, siteUrl: string): Stripe.Checkout.SessionCreateParams {
  if (product.priceCents <= 0) {
    throw new HttpError(400, "This pack is free. Enter your email on the product page to get the download.");
  }
  const origin = siteUrl.replace(/\/$/, "");
  return {
    mode: "payment",
    allow_promotion_codes: true,
    client_reference_id: product.handle,
    metadata: { handle: product.handle },
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "cad",
          unit_amount: product.priceCents,
          product_data: {
            name: product.title,
            description: product.seoDescription.slice(0, 500),
            metadata: { handle: product.handle },
          },
        },
      },
    ],
    success_url: `${origin}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/products/${product.handle}?checkout=cancelled`,
    integration_identifier: INTEGRATION_IDENTIFIER,
  };
}

export async function createCheckout(input: { handle: string }, deps: {
  getProduct: (handle: string) => CatalogProduct | undefined;
  siteUrl: string;
  createSession: (params: Stripe.Checkout.SessionCreateParams) => Promise<{ url: string | null }>;
}): Promise<{ ok: true; url: string } | { ok: false; status: number; error: string }> {
  const product = deps.getProduct(input.handle);
  if (!product) return { ok: false, status: 404, error: "Unknown pack." };
  try {
    const params = buildCheckoutSessionParams(product, deps.siteUrl);
    const session = await deps.createSession(params);
    if (!session.url) return { ok: false, status: 502, error: "Checkout did not return a URL." };
    return { ok: true, url: session.url };
  } catch (error) {
    if (error instanceof HttpError) return { ok: false, status: error.status, error: error.message };
    const code = error && typeof error === "object" && "code" in error ? String((error as { code?: unknown }).code) : "error";
    console.error(JSON.stringify({ event: "checkout_failed", code }));
    return { ok: false, status: 500, error: "Payments are not available right now." };
  }
}

export function resolveSiteUrl(req: Request, configured?: string | null, contextSiteUrl?: string | null): string {
  const requestUrl = new URL(req.url);
  if (requestUrl.hostname === "localhost" || requestUrl.hostname === "127.0.0.1") return requestUrl.origin;
  const site = configured || contextSiteUrl || requestUrl.origin;
  return site.replace(/\/$/, "");
}

export function isAllowedOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  let originUrl: URL;
  try {
    originUrl = new URL(origin);
  } catch {
    return false;
  }
  if (originUrl.hostname === "localhost" || originUrl.hostname === "127.0.0.1") return true;
  return originUrl.origin === new URL(req.url).origin;
}
