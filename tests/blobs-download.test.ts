import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { deliverableRequest, parseBlobsContext, readDeliverable } from "../src/server/blobs-download.ts";
import { edgeDownload, verifyToken } from "../netlify/edge-functions/download.ts";
import { buildDownloadLink } from "../src/server/signing.ts";
import { getProduct } from "../src/server/catalog.ts";

const context = {
  siteID: "site-123",
  token: "blob-token",
  edgeURL: "https://edge.example/",
};

function encode(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

describe("blob downloads", () => {
  it("reads the edge URL with the injected token and does not load the npm client", async () => {
    const raw = encode(context);
    assert.equal(parseBlobsContext(raw).siteID, "site-123");
    const request = deliverableRequest(context, "midnight-fuel-wallpaper-pack");
    assert.equal(request.signed, false);
    assert.equal(request.url, "https://edge.example/site-123/site:deliverables/midnight-fuel-wallpaper-pack");
    assert.equal(request.headers.authorization, "Bearer blob-token");

    const calls: string[] = [];
    const result = await readDeliverable(raw, "midnight-fuel-wallpaper-pack", async (url, init) => {
      calls.push(String(url));
      assert.equal(new Headers(init?.headers).get("authorization"), "Bearer blob-token");
      return new Response(new Uint8Array([1, 2, 3]), { headers: { "content-length": "250000000" } });
    });
    assert.deepEqual(calls, ["https://edge.example/site-123/site:deliverables/midnight-fuel-wallpaper-pack"]);
    assert.equal(result?.bytes, 250000000);
    assert.ok(result?.stream);
  });

  it("falls back to a signed URL when the runtime only has the API", async () => {
    const raw = encode({ siteID: "site-123", token: "blob-token" });
    const request = deliverableRequest(parseBlobsContext(raw), "flux-capacitor-wallpaper-pack");
    assert.equal(request.signed, true);
    assert.equal(
      request.url,
      "https://api.netlify.com/api/v1/blobs/site-123/site:deliverables/flux-capacitor-wallpaper-pack",
    );
    const calls: string[] = [];
    const result = await readDeliverable(raw, "flux-capacitor-wallpaper-pack", async (url, init) => {
      calls.push(String(url));
      if (calls.length === 1) {
        assert.equal(new Headers(init?.headers).get("accept"), "application/json;type=signed-url");
        return Response.json({ url: "https://signed.example/object" });
      }
      return new Response("zip", { headers: { "content-length": "4" } });
    });
    assert.deepEqual(calls, [
      "https://api.netlify.com/api/v1/blobs/site-123/site:deliverables/flux-capacitor-wallpaper-pack",
      "https://signed.example/object",
    ]);
    assert.equal(result?.bytes, 4);
  });

  it("accepts a token signed by the checkout function and streams the zip", async () => {
    const product = getProduct("midnight-fuel-wallpaper-pack");
    assert.ok(product);
    const secret = "test-download-secret";
    const now = Date.now();
    const link = buildDownloadLink({
      product,
      secret,
      siteUrl: "https://www.pixelatedobjects.com",
      ttlSeconds: 3600,
      now,
    });
    const claims = await verifyToken(link.token, secret, Math.floor(now / 1000) + 10);
    assert.equal(claims.handle, product.handle);
    const raw = encode(context);
    const response = await edgeDownload(link.token, secret, raw, async () => {
      return new Response(new Uint8Array([1]), { headers: { "content-length": String(250 * 1024 * 1024) } });
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-length"), String(250 * 1024 * 1024));
    assert.match(response.headers.get("content-disposition") || "", /Midnight-Fuel-Wallpaper\.zip/);
  });
});
