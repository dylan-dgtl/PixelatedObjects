# Pixelated Objects

Static storefront for [pixelatedobjects.com](https://www.pixelatedobjects.com). It sells the same digital wallpaper packs as the old Shopify shop (Elevate Digital Supply), keeps the product URLs at `/products/<handle>`, and checks out with Stripe.

Wallpaper images are in the repo. The zip files buyers download are not: they are about 900 MB combined, so they live in a Netlify Blobs store named `deliverables`.

## Pages

- `/` home, featured packs, and the free Tactile Lego pack
- `/shop` every pack, with filters for Desktop, Mobile, iPhone, Dark mode, Free, and New
- `/products/<handle>` gallery, price in CAD, buy button or free email form, and install notes
- `/pages/about`, `/pages/terms-of-service`, `/pages/refund-and-download-policy`, `/pages/contact`
- `/checkout/success` confirms a paid Stripe session and shows the download
- `/downloads/ready` shows a free-pack download after the email form

Old Shopify collection URLs redirect to `/shop` or the home page. See `netlify.toml`.

## What Dylan needs to set in Netlify

The site is already connected to this repo. Netlify deploys on push. Set these under **Project configuration → Environment variables**. Do not put them in git.

| Variable | Required | Where | What to paste |
| --- | --- | --- | --- |
| `STRIPE_SECRET_KEY` | Yes, for paid packs | Production (and a test value for Deploy Previews if you want to try checkout there) | A Stripe **restricted** key (`rk_test_...` or `rk_live_...`) is the right key. It can live in this variable. Give it Checkout Sessions **Write** (to start checkout) and Checkout Sessions **Read** (so the success page can confirm payment). A secret key (`sk_...`) also works, but a restricted key is safer. Use a [sandbox](https://docs.stripe.com/sandboxes) key while testing, and a live key only when you are ready to charge cards. |
| `STRIPE_WEBHOOK_SECRET` | Yes, before real orders | Same contexts as the Stripe key | The signing secret Stripe shows when you create the webhook (`whsec_...`). |
| `DOWNLOAD_SIGNING_SECRET` | Yes | All deploy contexts | A long random string. It signs download links. Generate one with `openssl rand -base64 32`. |
| `ORDER_EMAIL_WEBHOOK_URL` | No | Production, when you want email delivery | If this is empty, orders are still recorded and the success page still shows the link. Nothing is emailed. When you have any mail hook (Zapier, Make, a small function), set this to its URL. The site POSTs JSON: `{ from, to, subject, text, downloads }`. |
| `ORDER_EMAIL_FROM` | No | With the webhook above | Defaults to `Pixelated Objects <hello@elevatedm.ca>`. |
| `SITE_URL` | Already set for production | Production only | `netlify.toml` sets `https://www.pixelatedobjects.com` for the production context. Leave it unset on previews so download links use the preview URL. |
| `NETLIFY_SITE_ID` | Only on your computer | Not a site env var | Project ID from **Project configuration → General → Project information**. Used by the upload script. |
| `NETLIFY_AUTH_TOKEN` | Only on your computer | Not a site env var | A Netlify personal access token that can write Blobs. Used by the upload script. |

`NETLIFY_DB_URL` is created by Netlify when this repo is deployed. `@netlify/database` is installed, so the next production deploy provisions Postgres and applies `netlify/database/migrations`. You do not create that database by hand, and you do not paste a connection string into the site.

Local checkout uses a copy of the same names in `.env` (see `.env.example`). `netlify dev` reads that file. Never commit `.env`.

### Stripe webhook

In the Stripe Dashboard (test sandbox first, then live):

1. Developers → Webhooks → Add endpoint.
2. Endpoint URL: `https://www.pixelatedobjects.com/api/stripe-webhook`
3. Events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, and `checkout.session.async_payment_failed`.
4. Copy the signing secret into `STRIPE_WEBHOOK_SECRET`.

The webhook is what records the order and, when `ORDER_EMAIL_WEBHOOK_URL` is set, sends the download email. The success page is only the on-screen confirmation. A buyer who closes the tab still needs the webhook.

Checkout is Stripe-hosted, in CAD, with promotion codes turned on. The price is read from `src/data/catalog.json` on the server. The browser cannot change it.

Turn off the Netlify password once you have put the zip files in Blobs and the Stripe keys in place. Until then, buyers cannot complete a real download.

### Upload the zip files

Put one zip in a folder named with the product handle:

```text
deliverables/flux-capacitor-wallpaper-pack/Flux_Capacitor_Wallpaper_Pack.zip
deliverables/tactile-lego-mobile-pack/tactile_lego_wallpapers.zip
```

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

Then, from the repo root, with `NETLIFY_SITE_ID` and `NETLIFY_AUTH_TOKEN` exported:

```bash
npm run upload-deliverables
```

Add `--dry-run` to list files without uploading. Each zip is stored under the handle in the `deliverables` blob store. Zips are gitignored.

Download links are HMAC tokens in `/api/download?token=...`. Success-page links last 24 hours. Email links last 72 hours. The success page can mint a fresh link while the Stripe session stays paid.

**Netlify can only stream 20 MB from a function.** The download function refuses files larger than 18 MB instead of sending a truncated zip. These packs from the Shopify export are under that line: Flux Capacitor (~7 MB), Chromatic Fade (~9 MB), Retro Horizons (~0.6 MB). The other ten archives are larger (Midnight Fuel is about 250 MB). They can be stored in Blobs, and the buyer is told to email hello@elevatedm.ca if the download cannot start. Split a large pack into a zip under 18 MB, or replace the stored file, before relying on the button for that pack.

### Forms and free pack

The contact form is a Netlify Form named `contact`. In the Netlify UI, open **Forms** and confirm form detection is on. Submissions land there, and the buyer is sent to `/pages/message-sent`.

Tactile Lego is CA$0. The form posts to `/api/claim-free`, stores the email as a free order, and redirects to the download page. No Stripe charge.

## Local development

```bash
npm install
npm test
npm run build
npx netlify dev
```

`netlify dev` runs the static site and the functions together. Copy `.env.example` to `.env` and fill in test Stripe keys plus `DOWNLOAD_SIGNING_SECRET` before trying a purchase. Use Stripe’s test card `4242 4242 4242 4242`.

Without a local database, orders are written to the function log instead of Postgres. On Netlify they go into the `orders` table.

To rebuild the image catalog from `data/shopify/*.json` (this re-downloads the Shopify CDN files):

```bash
npm run prepare:content
```

## Scripts

- `npm run dev` — Astro only. Functions are not available.
- `npm test` — catalog, checkout pricing, signed links, free claims, and webhook decisions. Stripe and Blobs are mocked.
- `npm run build` — static site into `dist/`.
- `npm run upload-deliverables` — push zips to Netlify Blobs.
- `npm run db:generate` — write a new SQL migration after `db/schema.ts` changes. Commit the files under `netlify/database/migrations`. Netlify applies them on deploy. Do not run them against production yourself.
