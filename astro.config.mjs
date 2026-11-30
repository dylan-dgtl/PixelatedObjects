import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://www.pixelatedobjects.com",
  output: "static",
  trailingSlash: "ignore",
  compressHTML: true,
  build: {
    format: "directory",
  },
});
