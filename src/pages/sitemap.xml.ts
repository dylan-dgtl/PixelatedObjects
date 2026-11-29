import type { APIRoute } from "astro";
import { catalog } from "../server/catalog";
import pages from "../data/pages.json";

export const GET: APIRoute = () => {
  const site = "https://www.pixelatedobjects.com";
  const urls = [
    { loc: `${site}/`, lastmod: "2026-11-29" },
    { loc: `${site}/shop`, lastmod: "2026-11-29" },
    ...pages.map((page) => ({ loc: `${site}/pages/${page.handle}`, lastmod: "2026-11-29" })),
    { loc: `${site}/pages/contact`, lastmod: "2026-11-29" },
    ...catalog.products.map((product) => ({
      loc: `${site}/products/${product.handle}`,
      lastmod: product.updatedAt.slice(0, 10),
    })),
  ];
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((url) => `  <url><loc>${url.loc}</loc><lastmod>${url.lastmod}</lastmod></url>`).join("\n")}
</urlset>
`;
  return new Response(body, { headers: { "Content-Type": "application/xml; charset=utf-8" } });
};
