import { createHmac, timingSafeEqual } from "node:crypto";
import type { CatalogProduct } from "./catalog";

export class TokenError extends Error {
  constructor(message: "invalid" | "expired") {
    super(message);
    this.name = "TokenError";
  }
}

export type DownloadClaims = {
  key: string;
  handle: string;
  filename: string;
  exp: number;
};

export const SUCCESS_TTL_SECONDS = 60 * 60 * 24;
export const EMAIL_TTL_SECONDS = 60 * 60 * 72;

function encode(value: Buffer | string): string {
  const buffer = typeof value === "string" ? Buffer.from(value) : value;
  return buffer.toString("base64url");
}

export function signDownloadToken(claims: DownloadClaims, secret: string): string {
  if (!secret) throw new Error("DOWNLOAD_SIGNING_SECRET is not set");
  const payload = encode(JSON.stringify(claims));
  const signature = encode(createHmac("sha256", secret).update(payload).digest());
  return `${payload}.${signature}`;
}

export function verifyDownloadToken(token: string, secret: string, nowSec = Math.floor(Date.now() / 1000)): DownloadClaims {
  if (!secret) throw new TokenError("invalid");
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) throw new TokenError("invalid");
  const [payload, signature] = parts;
  const expected = encode(createHmac("sha256", secret).update(payload).digest());
  const actualBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  if (actualBuffer.length !== expectedBuffer.length || !timingSafeEqual(actualBuffer, expectedBuffer)) {
    throw new TokenError("invalid");
  }
  let claims: DownloadClaims;
  try {
    claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as DownloadClaims;
  } catch {
    throw new TokenError("invalid");
  }
  if (!claims || typeof claims.exp !== "number" || typeof claims.key !== "string" || typeof claims.handle !== "string") {
    throw new TokenError("invalid");
  }
  if (claims.key.includes("..") || claims.key.startsWith("/")) throw new TokenError("invalid");
  if (claims.exp < nowSec) throw new TokenError("expired");
  return claims;
}

export function buildDownloadLink(input: {
  product: CatalogProduct;
  secret: string;
  siteUrl: string;
  ttlSeconds: number;
  now?: number;
}): { token: string; url: string; readyUrl: string; expiresAt: string; filename: string } {
  const nowSec = Math.floor((input.now ?? Date.now()) / 1000);
  const exp = nowSec + input.ttlSeconds;
  const token = signDownloadToken(
    {
      key: input.product.handle,
      handle: input.product.handle,
      filename: input.product.filename,
      exp,
    },
    input.secret,
  );
  const origin = input.siteUrl.replace(/\/$/, "");
  return {
    token,
    filename: input.product.filename,
    expiresAt: new Date(exp * 1000).toISOString(),
    url: `${origin}/api/download?token=${encodeURIComponent(token)}`,
    readyUrl: `${origin}/downloads/ready?token=${encodeURIComponent(token)}`,
  };
}
