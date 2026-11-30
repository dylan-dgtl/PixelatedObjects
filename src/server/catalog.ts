import catalogJson from "../data/catalog.json";

export type CatalogImage = {
  alt: string;
  src: string;
  srcset: string;
  width: number;
  height: number;
  thumb: string;
};

export type CatalogProduct = {
  handle: string;
  title: string;
  descriptionHtml: string;
  descriptionPlain: string;
  seoTitle: string;
  seoDescription: string;
  priceAmount: string;
  priceCents: number;
  currency: "CAD";
  buyUrl: string;
  tags: string[];
  facets: string[];
  devices: string[];
  resolutions: string[];
  fileFormats: string[];
  filename: string;
  bytes: number;
  updatedAt: string;
  createdAt: string;
  images: CatalogImage[];
  ogImage: string;
};

type CatalogFile = {
  featuredHandles: string[];
  products: CatalogProduct[];
};

export const catalog = catalogJson as CatalogFile;

export function getProduct(handle: string): CatalogProduct | undefined {
  return catalog.products.find((product) => product.handle === handle);
}

export function purchaseUrl(product: CatalogProduct): string {
  return product.buyUrl.trim();
}

export function getFeatured(): CatalogProduct[] {
  return catalog.featuredHandles.flatMap((handle) => {
    const product = getProduct(handle);
    return product ? [product] : [];
  });
}

export const FILTERS = [
  { id: "desktop", label: "Desktop" },
  { id: "mobile", label: "Mobile" },
  { id: "iphone", label: "iPhone" },
  { id: "dark-mode", label: "Dark mode" },
  { id: "free", label: "Free" },
  { id: "new", label: "New" },
] as const;
