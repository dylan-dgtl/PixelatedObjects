/// <reference path="../.astro/types.d.ts" />

interface NetlifyEnv {
  get(name: string): string | undefined;
}

declare const Netlify: {
  env: NetlifyEnv;
};
