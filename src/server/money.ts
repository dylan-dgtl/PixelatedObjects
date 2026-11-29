export function toCents(amount: string): number {
  const [whole, frac = ""] = amount.trim().split(".");
  if (!/^\d+$/.test(whole || "") || !/^\d{0,2}$/.test(frac)) {
    throw new Error(`Invalid price: ${amount}`);
  }
  return Number(whole) * 100 + Number((frac + "00").slice(0, 2));
}

export function formatCad(cents: number): string {
  if (cents <= 0) return "Free";
  return `CA$${(cents / 100).toFixed(2)}`;
}

export function formatBytes(bytes: number): string {
  if (!bytes) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const mb = bytes / (1024 * 1024);
  return `${mb >= 10 ? mb.toFixed(0) : mb.toFixed(1)} MB`;
}
