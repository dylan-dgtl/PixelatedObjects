import type { CatalogProduct } from "./catalog";
import { json } from "./checkout";
import { downloadEmailText, sendDownloadEmail } from "./email";
import { buildDownloadLink, SUCCESS_TTL_SECONDS } from "./signing";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function claimFree(input: { handle: string; email: string; honeypot?: string }, deps: {
  getProduct: (handle: string) => CatalogProduct | undefined;
  siteUrl: string;
  secret: string;
  now?: number;
  webhookUrl?: string;
  emailFrom?: string;
  recordLead: (lead: { email: string; handle: string }) => Promise<void>;
}): Promise<{ ok: true; readyUrl: string; url: string; expiresAt: string; title: string } | { ok: false; status: number; error: string }> {
  if (input.honeypot && input.honeypot.trim()) return { ok: false, status: 400, error: "Unable to send that pack." };
  const email = input.email.trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 320) return { ok: false, status: 400, error: "Enter a valid email address." };
  const product = deps.getProduct(input.handle);
  if (!product) return { ok: false, status: 404, error: "Unknown pack." };
  if (product.priceCents > 0) return { ok: false, status: 400, error: "This pack is paid. Use the buy button." };
  const link = buildDownloadLink({
    product,
    secret: deps.secret,
    siteUrl: deps.siteUrl,
    ttlSeconds: SUCCESS_TTL_SECONDS,
    now: deps.now,
  });
  try {
    await deps.recordLead({ email, handle: product.handle });
  } catch {
    console.error(JSON.stringify({ event: "free_lead_failed", handle: product.handle }));
  }
  try {
    await sendDownloadEmail(
      {
        to: email,
        subject: `Your ${product.title} download`,
        text: downloadEmailText([
          {
            handle: product.handle,
            title: product.title,
            filename: product.filename,
            url: link.url,
            expiresAt: link.expiresAt,
          },
        ]),
        downloadUrls: [
          {
            handle: product.handle,
            title: product.title,
            filename: product.filename,
            url: link.url,
            expiresAt: link.expiresAt,
          },
        ],
      },
      deps.webhookUrl,
      deps.emailFrom,
    );
  } catch {
    console.error(JSON.stringify({ event: "free_email_failed", handle: product.handle }));
  }
  return { ok: true, readyUrl: link.readyUrl, url: link.url, expiresAt: link.expiresAt, title: product.title };
}

export function claimErrorResponse(status: number, error: string, wantsHtml: boolean): Response {
  if (!wantsHtml) return json(status, { error });
  return new Response(errorPage(error), {
    status,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}

function errorPage(message: string): string {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Download</title><body style="font-family:system-ui;background:#0e0e0c;color:#f4f1ea;padding:2rem"><p>${escapeHtml(message)}</p><p><a style="color:#f4f1ea" href="/shop">Back to the shop</a></p></body></html>`;
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const map: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
    return map[character] || character;
  });
}
