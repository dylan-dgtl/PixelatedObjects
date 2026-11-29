export type BlobsContext = {
  siteID?: string;
  token?: string;
  edgeURL?: string;
  apiURL?: string;
};

const STORE = "site:deliverables";

export function parseBlobsContext(raw: string | undefined | null): BlobsContext {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(decodeBase64(raw)) as BlobsContext;
    if (!parsed || typeof parsed !== "object") return {};
    return parsed;
  } catch {
    return {};
  }
}

export function deliverableRequest(context: BlobsContext, key: string): { url: string; headers: Record<string, string>; signed: boolean } {
  if (!context.siteID || !context.token) throw new Error("Netlify Blobs is not configured");
  if (key.includes("..") || key.startsWith("/")) throw new Error("Invalid deliverable key");
  const objectPath = `/${context.siteID}/${STORE}/${key}`;
  if (context.edgeURL) {
    return {
      url: new URL(objectPath, context.edgeURL).toString(),
      headers: { authorization: `Bearer ${context.token}` },
      signed: false,
    };
  }
  return {
    url: new URL(`/api/v1/blobs${objectPath}`, context.apiURL || "https://api.netlify.com").toString(),
    headers: {
      authorization: `Bearer ${context.token}`,
      accept: "application/json;type=signed-url",
    },
    signed: true,
  };
}

export async function readDeliverable(
  contextRaw: string | undefined,
  key: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ stream: ReadableStream | null; bytes?: number } | null> {
  const request = deliverableRequest(parseBlobsContext(contextRaw), key);
  if (!request.signed) {
    return streamFrom(await fetchImpl(request.url, { headers: request.headers }));
  }
  const signed = await fetchImpl(request.url, { headers: request.headers });
  if (signed.status === 404) {
    await signed.body?.cancel().catch(() => undefined);
    return null;
  }
  if (!signed.ok) {
    await signed.body?.cancel().catch(() => undefined);
    throw new Error(`Blobs signed URL request failed (${signed.status})`);
  }
  const payload = (await signed.json()) as { url?: string };
  if (!payload.url) throw new Error("Blobs signed URL response did not include a url");
  return streamFrom(await fetchImpl(payload.url));
}

async function streamFrom(response: Response): Promise<{ stream: ReadableStream | null; bytes?: number } | null> {
  if (response.status === 404) {
    await response.body?.cancel().catch(() => undefined);
    return null;
  }
  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error(`Blobs read failed (${response.status})`);
  }
  const bytes = Number(response.headers.get("content-length") || 0);
  return { stream: response.body, bytes: Number.isFinite(bytes) ? bytes : 0 };
}

function decodeBase64(value: string): string {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), "=");
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}
