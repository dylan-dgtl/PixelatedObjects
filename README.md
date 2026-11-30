# Pixelated Objects

A static storefront for [pixelatedobjects.com](https://www.pixelatedobjects.com). It lists the same wallpaper packs as the old Shopify shop, at the same `/products/<handle>` addresses. Checkout and zip delivery are not part of this site. Each pack’s **Buy now** button will later open a Gumroad or Payhip product.

No environment variables are required. The site builds and deploys on Netlify from this repository.

## Pages

- `/` — headline and the featured packs
- `/shop` — every pack, with filters for Desktop, Mobile, iPhone, Dark mode, Free, and New
- `/products/<handle>` — gallery, CAD price, description, and Buy now
- `/pages/about`, `/pages/terms-of-service`, `/pages/refund-and-download-policy`, `/pages/contact`

Old Shopify collection URLs redirect to `/shop` or the home page. See `netlify.toml`.

## Set a buy link

Buy URLs live on each product in `src/data/catalog.json`, in the `buyUrl` field. They start empty. An empty value shows **Buy now** with a small “Coming soon” note and does not leave the page.

When a Gumroad or Payhip product exists:

1. Open `src/data/catalog.json`.
2. Find the product by its `handle` (the same handle as the old Shopify URL).
3. Set `buyUrl` to the full product URL, for example `https://pixelatedobjects.gumroad.com/l/terrain` or the Payhip equivalent.
4. Commit and push. Netlify deploys the site. **Buy now** then opens that URL in a new tab.

Use the same field for the free Tactile Lego pack (`tactile-lego-mobile-pack`). Point it at the $0 Gumroad or Payhip product when that exists.

Handles:

- `terrain-no-01-wallpaper-pack`
- `metallic-space-mobile-pack`
- `midnight-fuel-wallpaper-pack`
- `flux-capacitor-wallpaper-pack`
- `grain-theory-mobile-wallpaper-pack`
- `iphone-18-celebration-dark-mode`
- `woven-happiness-wallpaper-pack`
- `chromatic-fade-mobile-wallpaper-pack`
- `retro-horizons-mobile-wallpaper-pack`
- `honeycomb-glow-mobile-pack`
- `tactile-lego-mobile-pack`
- `quiet-escape-wallpaper-pack`
- `soft-waves-wallpaper-pack`

`npm run prepare:content` rebuilds the catalog from `data/shopify/` and keeps any `buyUrl` values already in the catalog.

## Deploy

The repository is connected to Netlify. A push to the production branch publishes the site. The build command is `npm run build` and the publish directory is `dist`, both set in `netlify.toml`.

Locally:

```bash
npm install
npm test
npm run build
npm run dev
```

The contact form and the footer email form are Netlify Forms (`contact` and `newsletter`). In the Netlify UI, confirm form detection is on under Forms. Nothing else has to be configured.

Prices are in CAD and display with a dollar sign, matching the previous shop.
