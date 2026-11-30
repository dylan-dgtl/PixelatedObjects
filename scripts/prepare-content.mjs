import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";

const root = new URL("..", import.meta.url).pathname;
const products = JSON.parse(await readFile(join(root, "data/shopify/products.json"), "utf8"));
const collections = JSON.parse(await readFile(join(root, "data/shopify/collections.json"), "utf8"));
const pages = JSON.parse(await readFile(join(root, "data/shopify/pages.json"), "utf8"));

const WIDTHS = [640, 960, 1400];

function toCents(amount) {
  const [whole, frac = ""] = String(amount).trim().split(".");
  if (!/^\d+$/.test(whole || "") || !/^\d{0,2}$/.test(frac)) {
    throw new Error(`Invalid price: ${amount}`);
  }
  return Number(whole) * 100 + Number((frac + "00").slice(0, 2));
}

function cleanHtml(html) {
  return String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/\son\w+\s*=\s*"[^"]*"/gi, "")
    .replace(/\son\w+\s*=\s*'[^']*'/gi, "")
    .replace(/javascript:/gi, "")
    .replace(/<\/span>\s*<span[^>]*>/gi, " ")
    .replace(/<\/?span[^>]*>/gi, "")
    .replace(/<h6(\s[^>]*)?>/gi, "<p>")
    .replace(/<\/h6>/gi, "</p>")
    .replace(/<p>\s*(&nbsp;|\u00a0|<br\s*\/?>|\s)*<\/p>/gi, "")
    .replace(/Elevate Digital Supply/g, "Pixelated Objects")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const DEVICE_LABELS = {
  desktop: "Desktop",
  mobile: "Mobile",
  iphone: "iPhone",
  ios: "iOS",
  android: "Android",
  tablet: "Tablet",
  smartwatch: "Smartwatch",
  macbook: "MacBook",
};

function facetsFor(product) {
  const tags = new Set((product.tags || []).map((tag) => tag.toLowerCase()));
  const devices = new Set((product.devices || []).map((device) => device.toLowerCase()));
  const facets = new Set();
  if (tags.has("desktop") || devices.has("desktop") || devices.has("macbook")) facets.add("desktop");
  if (
    tags.has("mobile") ||
    devices.has("mobile") ||
    devices.has("iphone") ||
    devices.has("android") ||
    devices.has("ios")
  ) {
    facets.add("mobile");
  }
  if (tags.has("iphone") || devices.has("iphone") || devices.has("ios")) facets.add("iphone");
  if (tags.has("new-arrival")) facets.add("new");
  if (toCents(product.price.amount) === 0) facets.add("free");
  const blob = `${product.title} ${product.description_plain}`.toLowerCase();
  if (blob.includes("dark mode") || blob.includes("dark-mode")) facets.add("dark-mode");
  return [...facets];
}

function formatResolution(entry) {
  if (entry.width && entry.height) return `${entry.width} × ${entry.height}`;
  if (entry.label) return entry.label;
  return null;
}

async function download(url) {
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { "user-agent": "PixelatedObjectsImageFetch/1.0" },
      });
      if (!response.ok) throw new Error(`${response.status} ${url}`);
      return Buffer.from(await response.arrayBuffer());
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 400 * attempt));
    }
  }
  throw lastError;
}

async function optimizeImage(buffer, directory, index) {
  const base = sharp(buffer, { failOn: "none" }).rotate();
  const meta = await base.metadata();
  const sourceWidth = meta.width || 1400;
  const variants = [];
  for (const width of WIDTHS) {
    if (width > sourceWidth && variants.length > 0) continue;
    const target = Math.min(width, sourceWidth);
    const file = `${index}-${target}.webp`;
    const out = join(directory, file);
    const info = await sharp(buffer, { failOn: "none" })
      .rotate()
      .resize({ width: target, withoutEnlargement: true })
      .webp({ quality: 74, effort: 4 })
      .toFile(out);
    variants.push({
      width: info.width,
      height: info.height,
      file,
      publicPath: null,
    });
  }
  const unique = [];
  const seen = new Set();
  for (const variant of variants) {
    if (seen.has(variant.width)) continue;
    seen.add(variant.width);
    unique.push(variant);
  }
  return unique;
}

const catalogPath = join(root, "src/data/catalog.json");
let previousBuyUrls = {};
try {
  const previous = JSON.parse(await readFile(catalogPath, "utf8"));
  for (const product of previous.products || []) previousBuyUrls[product.handle] = product.buyUrl || "";
} catch {
  previousBuyUrls = {};
}

const catalogProducts = [];

for (const product of products) {
  const directory = join(root, "public/images/products", product.handle);
  await mkdir(directory, { recursive: true });
  const images = [];
  let position = 0;
  for (const image of product.images) {
    position += 1;
    process.stdout.write(`image ${product.handle} ${position}/${product.images.length}\n`);
    const buffer = await download(image.url);
    const variants = await optimizeImage(buffer, directory, position);
    const publicBase = `/images/products/${product.handle}`;
    const largest = variants[variants.length - 1];
    const thumb = variants[0];
    images.push({
      alt: image.alt || product.title,
      src: `${publicBase}/${largest.file}`,
      srcset: variants.map((variant) => `${publicBase}/${variant.file} ${variant.width}w`).join(", "),
      width: largest.width,
      height: largest.height,
      thumb: `${publicBase}/${thumb.file}`,
    });
    if (position === 1) {
      await sharp(buffer, { failOn: "none" })
        .rotate()
        .resize(1200, 630, { fit: "contain", background: { r: 9, g: 9, b: 9, alpha: 1 } })
        .jpeg({ quality: 78, mozjpeg: true })
        .toFile(join(directory, "og.jpg"));
    }
  }

  const resolutions = [];
  for (const entry of product.resolutions || []) {
    const label = formatResolution(entry);
    if (label && !resolutions.includes(label)) resolutions.push(label);
  }
  const devices = [];
  for (const device of product.devices || []) {
    const label = DEVICE_LABELS[device.toLowerCase()] || device;
    if (!devices.includes(label)) devices.push(label);
  }

  catalogProducts.push({
    handle: product.handle,
    title: product.title,
    descriptionHtml: cleanHtml(product.description_html),
    descriptionPlain: String(product.description_plain || "").replace(/\s+/g, " ").trim(),
    seoTitle: String(product.seo?.title || product.title).replaceAll("Elevate Digital Supply", "Pixelated Objects"),
    seoDescription: String(product.seo?.meta_description || "").replaceAll(
      "Elevate Digital Supply",
      "Pixelated Objects",
    ),
    priceAmount: Number(product.price.amount).toFixed(2),
    priceCents: toCents(product.price.amount),
    currency: "CAD",
    buyUrl: previousBuyUrls[product.handle] || "",
    tags: product.tags || [],
    facets: facetsFor(product),
    devices,
    resolutions,
    fileFormats: product.file_formats || [],
    filename: product.deliverable?.filename || `${product.handle}.zip`,
    bytes: product.deliverable?.bytes || 0,
    updatedAt: product.updated_at,
    createdAt: product.created_at,
    images,
    ogImage: `/images/products/${product.handle}/og.jpg`,
  });
}

const frontpage = collections.find((collection) => collection.handle === "frontpage");
const wallpapers = collections.find((collection) => collection.handle === "wallpapers");
const featuredHandles = (frontpage?.products || []).map((product) => product.handle);
const shopOrder = (wallpapers?.products || []).map((product) => product.handle);
catalogProducts.sort((a, b) => shopOrder.indexOf(a.handle) - shopOrder.indexOf(b.handle));

const catalog = { featuredHandles, products: catalogProducts };
await mkdir(join(root, "src/data"), { recursive: true });
await writeFile(join(root, "src/data/catalog.json"), JSON.stringify(catalog));

const pageCopy = pages
  .filter((page) => page.handle !== "contact")
  .map((page) => ({
    handle: page.handle,
    title: page.title,
    html: cleanHtml(page.body_html),
    seoTitle: `${page.title} | Pixelated Objects`,
    seoDescription: String(page.body_summary || "")
      .replaceAll("Elevate Digital Supply", "Pixelated Objects")
      .slice(0, 160),
  }));
await writeFile(join(root, "src/data/pages.json"), JSON.stringify(pageCopy, null, 2));

const faviconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
  <rect width="32" height="32" rx="6" fill="#090909"/>
  <rect x="4" y="4" width="10" height="10" fill="#d6ff4a"/>
  <rect x="18" y="4" width="10" height="10" fill="#f3f0e8"/>
  <rect x="4" y="18" width="10" height="10" fill="#f3f0e8"/>
  <rect x="18" y="18" width="10" height="10" fill="#d6ff4a"/>
</svg>`;
await writeFile(join(root, "public/favicon.svg"), faviconSvg);
await sharp(Buffer.from(faviconSvg)).resize(180, 180).png().toFile(join(root, "public/apple-touch-icon.png"));
await sharp(Buffer.from(faviconSvg)).resize(32, 32).png().toFile(join(root, "public/favicon-32.png"));

const imageBytes = catalogProducts.reduce((sum, product) => sum + product.images.length, 0);
console.log(`catalog products ${catalogProducts.length}, gallery images ${imageBytes}`);
