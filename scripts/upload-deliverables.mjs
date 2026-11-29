import { readdir, readFile, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import { getStore } from "@netlify/blobs";

const root = new URL("..", import.meta.url).pathname;
const folder = join(root, "deliverables");
const dryRun = process.argv.includes("--dry-run");
const siteID = process.env.NETLIFY_SITE_ID;
const token = process.env.NETLIFY_AUTH_TOKEN || process.env.NETLIFY_BLOBS_TOKEN;
const LIMIT = 18 * 1024 * 1024;

if (!dryRun && (!siteID || !token)) {
  console.error("Set NETLIFY_SITE_ID and NETLIFY_AUTH_TOKEN (a personal access token that can write Blobs).");
  console.error("Find the site ID under Project configuration → General → Project information.");
  process.exit(1);
}

const store = dryRun ? null : getStore("deliverables", { siteID, token });
const entries = await readdir(folder, { withFileTypes: true });
let uploaded = 0;

for (const entry of entries) {
  if (!entry.isDirectory()) continue;
  const handle = entry.name;
  const dir = join(folder, handle);
  const zips = (await readdir(dir)).filter((name) => name.toLowerCase().endsWith(".zip"));
  if (zips.length !== 1) {
    console.error(`${handle}: expected exactly one .zip, found ${zips.length}.`);
    process.exitCode = 1;
    continue;
  }
  const filename = zips[0];
  const path = join(dir, filename);
  const info = await stat(path);
  const warning = info.size > LIMIT ? " WARNING: over Netlify's 20 MB function response limit" : "";
  console.log(`${dryRun ? "would upload" : "uploading"} ${handle} ← ${filename} (${info.size} bytes)${warning}`);
  if (dryRun) continue;
  const bytes = await readFile(path);
  await store.set(handle, bytes, {
    metadata: {
      filename: basename(filename),
      contentType: "application/zip",
      bytes: String(info.size),
    },
  });
  uploaded += 1;
}

if (!dryRun) console.log(`Uploaded ${uploaded} pack${uploaded === 1 ? "" : "s"} to the "deliverables" store.`);
