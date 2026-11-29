export function readEnv(name: string): string | undefined {
  if (typeof Netlify !== "undefined" && Netlify?.env) return Netlify.env.get(name);
  return process.env[name];
}
