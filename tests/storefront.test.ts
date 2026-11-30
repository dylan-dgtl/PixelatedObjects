import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { catalog, getProduct, purchaseUrl } from "../src/server/catalog.ts";
import { formatCad, toCents } from "../src/server/money.ts";
import pages from "../src/data/pages.json" with { type: "json" };

describe("catalog", () => {
  it("keeps the 13 Shopify handles and empty buy links", () => {
    assert.equal(catalog.products.length, 13);
    assert.equal(new Set(catalog.products.map((product) => product.handle)).size, 13);
    for (const product of catalog.products) {
      assert.equal(product.buyUrl, "");
      assert.equal(purchaseUrl(product), "");
      assert.equal(product.priceCents, toCents(product.priceAmount));
      assert.ok(product.seoTitle.length > 0);
      assert.ok(product.images.every((image) => image.alt.length > 0));
    }
    assert.equal(getProduct("tactile-lego-mobile-pack")?.priceCents, 0);
    assert.equal(getProduct("soft-waves-wallpaper-pack")?.priceCents, 499);
    assert.equal(JSON.stringify(catalog).includes("Elevate Digital Supply"), false);
    assert.equal(JSON.stringify(pages).includes("Elevate Digital Supply"), false);
  });
});

describe("money", () => {
  it("shows store prices in dollars and marks the free pack", () => {
    assert.equal(toCents("4.99"), 499);
    assert.equal(toCents("0.00"), 0);
    assert.equal(formatCad(299), "$2.99");
    assert.equal(formatCad(0), "Free");
  });
});
