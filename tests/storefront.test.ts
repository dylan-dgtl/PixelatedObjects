import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { catalog, getProduct } from "../src/server/catalog.ts";
import { claimFree, escapeHtml } from "../src/server/claim.ts";
import { createCheckout, resolveSiteUrl } from "../src/server/checkout.ts";
import { MAX_STREAM_BYTES, downloadResponse } from "../src/server/download.ts";
import { readyPage } from "../src/server/download-page.ts";
import { downloadEmailText, sendDownloadEmail } from "../src/server/email.ts";
import { checkoutSessionResult, fulfillCheckoutEvent, shouldSendDownloadEmail, type SessionLike } from "../src/server/fulfillment.ts";
import { formatCad, toCents } from "../src/server/money.ts";
import { SUCCESS_TTL_SECONDS, buildDownloadLink, signDownloadToken, verifyDownloadToken } from "../src/server/signing.ts";

const secret = "test-download-secret";
const now = Date.parse("2026-11-29T00:00:00Z");

function hasKey(value: unknown, key: string): boolean {
  if (!value || typeof value !== "object") return false;
  if (Array.isArray(value)) return value.some((item) => hasKey(item, key));
  return Object.prototype.hasOwnProperty.call(value, key) || Object.values(value).some((item) => hasKey(item, key));
}

describe("catalog", () => {
  it("has the 13 Shopify packs and keeps handles", () => {
    assert.equal(catalog.products.length, 13);
    assert.equal(new Set(catalog.products.map((product) => product.handle)).size, 13);
    assert.ok(getProduct("tactile-lego-mobile-pack"));
    assert.equal(getProduct("soft-waves-wallpaper-pack")?.priceCents, 499);
  });

  it("prices the free pack at zero and never leaves the old brand name", () => {
    const free = getProduct("tactile-lego-mobile-pack");
    assert.equal(free?.priceCents, 0);
    assert.ok(free?.facets.includes("free"));
    const blob = JSON.stringify(catalog);
    assert.equal(blob.includes("Elevate Digital Supply"), false);
    for (const product of catalog.products) {
      assert.equal(product.priceCents, toCents(product.priceAmount));
      assert.ok(product.seoTitle.length > 0);
      assert.ok(product.seoDescription.length > 0);
      assert.ok(product.images.length > 0);
      assert.ok(product.images.every((image) => image.alt.length > 0));
      assert.ok(product.filename.endsWith(".zip"));
    }
  });
});

describe("checkout", () => {
  it("prices from the catalog and ignores a client-supplied price", async () => {
    const seen: unknown[] = [];
    const result = await createCheckout(
      { handle: "flux-capacitor-wallpaper-pack" },
      {
        getProduct,
        siteUrl: "https://www.pixelatedobjects.com",
        createSession: async (params) => {
          seen.push(params);
          return { url: "https://checkout.stripe.com/c/pay/cs_test_123" };
        },
      },
    );
    assert.equal(result.ok, true);
    const params = seen[0] as { line_items?: Array<{ price_data?: { unit_amount?: number; currency?: string } }>; allow_promotion_codes?: boolean };
    assert.equal(params.allow_promotion_codes, true);
    assert.equal(params.line_items?.[0]?.price_data?.currency, "cad");
    assert.equal(params.line_items?.[0]?.price_data?.unit_amount, 299);
    assert.equal(hasKey(params, "payment_method_types"), false);
    assert.equal(hasKey(params, "integration_identifier"), true);
  });

  it("rejects free and unknown packs", async () => {
    const free = await createCheckout(
      { handle: "tactile-lego-mobile-pack" },
      { getProduct, siteUrl: "https://www.pixelatedobjects.com", createSession: async () => ({ url: "nope" }) },
    );
    assert.equal(free.ok, false);
    if (!free.ok) assert.equal(free.status, 400);
    const missing = await createCheckout(
      { handle: "not-a-pack" },
      { getProduct, siteUrl: "https://www.pixelatedobjects.com", createSession: async () => ({ url: "nope" }) },
    );
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.status, 404);
  });

  it("uses the request origin on localhost", () => {
    const req = new Request("http://localhost:8888/api/checkout");
    assert.equal(resolveSiteUrl(req, "https://www.pixelatedobjects.com"), "http://localhost:8888");
    const prod = new Request("https://www.pixelatedobjects.com/api/checkout");
    assert.equal(resolveSiteUrl(prod, "https://www.pixelatedobjects.com"), "https://www.pixelatedobjects.com");
  });
});

describe("signing and downloads", () => {
  it("round-trips a token and rejects tampering or expiry", () => {
    const product = getProduct("flux-capacitor-wallpaper-pack");
    assert.ok(product);
    const link = buildDownloadLink({ product, secret, siteUrl: "https://www.pixelatedobjects.com", ttlSeconds: 60, now });
    const claims = verifyDownloadToken(link.token, secret, Math.floor(now / 1000) + 10);
    assert.equal(claims.handle, product.handle);
    assert.throws(() => verifyDownloadToken(link.token, "other-secret", Math.floor(now / 1000) + 10));
    assert.throws(() => verifyDownloadToken(`${link.token}x`, secret, Math.floor(now / 1000) + 10));
    assert.throws(() => verifyDownloadToken(link.token, secret, Math.floor(now / 1000) + 120));
    const flipped = link.token.slice(0, -2) + (link.token.endsWith("a") ? "b" : "a");
    assert.throws(() => verifyDownloadToken(flipped, secret, Math.floor(now / 1000) + 10));
  });

  it("streams a small blob and refuses an oversized one", async () => {
    const product = getProduct("retro-horizons-mobile-wallpaper-pack");
    assert.ok(product);
    const link = buildDownloadLink({ product, secret, siteUrl: "https://www.pixelatedobjects.com", ttlSeconds: SUCCESS_TTL_SECONDS, now });
    const ok = await downloadResponse(link.token, {
      secret,
      now,
      getBlob: async () => ({ stream: new ReadableStream(), bytes: 1000, filename: product.filename }),
    });
    assert.equal(ok.status, 200);
    assert.match(ok.headers.get("content-type") || "", /zip/);
    assert.match(ok.headers.get("content-disposition") || "", /attachment/);

    const big = await downloadResponse(link.token, {
      secret,
      now,
      getBlob: async () => ({ stream: new ReadableStream(), bytes: MAX_STREAM_BYTES + 1, filename: product.filename }),
    });
    assert.equal(big.status, 413);
    const missing = await downloadResponse(link.token, { secret, now, getBlob: async () => null });
    assert.equal(missing.status, 404);
    const expired = await downloadResponse(link.token, { secret, now: now + SUCCESS_TTL_SECONDS * 1000 + 5000, getBlob: async () => ({ stream: new ReadableStream(), bytes: 10 }) });
    assert.equal(expired.status, 401);
  });

  it("escapes the ready page", () => {
    assert.match(escapeHtml(`<script>`), /&lt;script&gt;/);
    const bad = signDownloadToken({ key: "flux-capacitor-wallpaper-pack", handle: "flux-capacitor-wallpaper-pack", filename: "a.zip", exp: 10 }, secret);
    const page = readyPage(bad, secret, now);
    assert.equal(page.status, 401);
    const product = getProduct("flux-capacitor-wallpaper-pack");
    assert.ok(product);
    const link = buildDownloadLink({ product, secret, siteUrl: "https://www.pixelatedobjects.com", ttlSeconds: 60, now });
    const ready = readyPage(link.token, secret, now);
    assert.equal(ready.status, 200);
    assert.match(ready.html, /Download zip/);
    assert.equal(ready.html.includes("<script>"), false);
  });
});

describe("free packs", () => {
  it("captures an email and returns a link without trusting a price", async () => {
    const leads: string[] = [];
    const result = await claimFree(
      { handle: "tactile-lego-mobile-pack", email: "Dylan@Example.com" },
      {
        getProduct,
        siteUrl: "https://www.pixelatedobjects.com",
        secret,
        now,
        recordLead: async (lead) => {
          leads.push(lead.email);
        },
      },
    );
    assert.equal(result.ok, true);
    assert.deepEqual(leads, ["dylan@example.com"]);
    const paid = await claimFree(
      { handle: "midnight-fuel-wallpaper-pack", email: "a@b.co" },
      { getProduct, siteUrl: "https://www.pixelatedobjects.com", secret, recordLead: async () => {} },
    );
    assert.equal(paid.ok, false);
    const invalid = await claimFree(
      { handle: "tactile-lego-mobile-pack", email: "not-an-email" },
      { getProduct, siteUrl: "https://www.pixelatedobjects.com", secret, recordLead: async () => {} },
    );
    assert.equal(invalid.ok, false);
  });
});

describe("fulfillment", () => {
  function session(overrides: Partial<SessionLike> = {}): SessionLike {
    return {
      id: "cs_test_abc123",
      payment_status: "paid",
      amount_total: 299,
      currency: "cad",
      customer_details: { email: "buyer@example.com" },
      metadata: { handle: "flux-capacitor-wallpaper-pack" },
      ...overrides,
    };
  }

  it("returns a download only after payment_status is paid", () => {
    const paid = checkoutSessionResult("cs_test_abc123", session(), { siteUrl: "https://www.pixelatedobjects.com", secret, now });
    assert.equal(paid.status, 200);
    assert.equal((paid.body.downloads as Array<{ url: string }>)[0]?.url.includes("/api/download?token="), true);
    const unpaid = checkoutSessionResult("cs_test_abc123", session({ payment_status: "unpaid" }), {
      siteUrl: "https://www.pixelatedobjects.com",
      secret,
      now,
    });
    assert.equal(unpaid.status, 402);
    assert.equal(unpaid.body.paid, false);
    assert.equal("downloads" in unpaid.body, false);
  });

  it("emails from the webhook once, and not when the payment is unpaid", async () => {
    const emails: string[] = [];
    const orders: string[] = [];
    const deps = {
      siteUrl: "https://www.pixelatedobjects.com",
      secret,
      now,
      webhookUrl: "https://example.com/email",
      getProduct,
      recordOrder: async (order: { paymentStatus: string; stripeSessionId: string | null }) => {
        orders.push(order.paymentStatus);
        return { shouldEmail: shouldSendDownloadEmail({ paymentStatus: order.paymentStatus, emailStatus: orders.filter((status) => status === "paid").length > 1 ? "sent" : null }) };
      },
      markEmailStatus: async () => {},
      sendEmail: async (message: { to: string }) => {
        emails.push(message.to);
        return { sent: true };
      },
    };
    const paid = await fulfillCheckoutEvent({ type: "checkout.session.completed", data: { object: session() } }, deps);
    assert.equal(paid.body.fulfilled, true);
    assert.deepEqual(emails, ["buyer@example.com"]);
    const again = await fulfillCheckoutEvent({ type: "checkout.session.completed", data: { object: session() } }, deps);
    assert.equal(again.body.duplicate, true);
    assert.equal(emails.length, 1);

    const unpaid = await fulfillCheckoutEvent(
      { type: "checkout.session.completed", data: { object: session({ id: "cs_test_unpaid1", payment_status: "unpaid" }) } },
      deps,
    );
    assert.equal(unpaid.body.fulfilled, false);
    assert.equal(emails.length, 1);

    const delayed = await fulfillCheckoutEvent(
      { type: "checkout.session.async_payment_succeeded", data: { object: session({ id: "cs_test_async123" }) } },
      { ...deps, recordOrder: async () => ({ shouldEmail: true }) },
    );
    assert.equal(delayed.body.emailed, true);

    const failed = await fulfillCheckoutEvent(
      { type: "checkout.session.async_payment_failed", data: { object: session({ id: "cs_test_failed1", payment_status: "unpaid" }) } },
      deps,
    );
    assert.equal(failed.body.reason, "payment_failed");
    assert.equal(emails.length, 2);
  });

  it("skips email when the webhook URL is unset", async () => {
    const statuses: string[] = [];
    const result = await fulfillCheckoutEvent(
      { type: "checkout.session.completed", data: { object: session({ id: "cs_test_skipmail" }) } },
      {
        siteUrl: "https://www.pixelatedobjects.com",
        secret,
        now,
        recordOrder: async () => ({ shouldEmail: true }),
        markEmailStatus: async (_id, status) => {
          statuses.push(status);
        },
      },
    );
    assert.equal(result.body.emailed, false);
    assert.deepEqual(statuses, ["skipped"]);
    const skipped = await sendDownloadEmail(
      { to: "a@b.co", subject: "x", text: downloadEmailText([]), downloadUrls: [] },
      undefined,
      undefined,
    );
    assert.equal(skipped.sent, false);
  });
});

describe("money", () => {
  it("formats CAD without float drift", () => {
    assert.equal(toCents("4.99"), 499);
    assert.equal(toCents("0.00"), 0);
    assert.equal(formatCad(299), "CA$2.99");
    assert.equal(formatCad(0), "Free");
  });
});
