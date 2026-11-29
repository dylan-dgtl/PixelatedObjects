export type DownloadLink = {
  handle: string;
  url: string;
  filename: string;
  expiresAt: string;
  title: string;
};

export type DownloadEmail = {
  to: string;
  subject: string;
  text: string;
  downloadUrls: DownloadLink[];
};

export function downloadEmailText(links: DownloadLink[]): string {
  const blocks = links.map((link) => {
    const when = new Date(link.expiresAt).toUTCString();
    return [`${link.title}`, `File: ${link.filename}`, `Download: ${link.url}`, `This link expires ${when}.`].join("\n");
  });
  return [
    "Your Pixelated Objects download is ready.",
    "",
    ...blocks.flatMap((block) => [block, ""]),
    "Personal use only. Redistribution, resale, or sharing is not permitted.",
    "If a link expires, reply to this email and we will send a new one.",
    "",
    "— Pixelated Objects",
  ].join("\n");
}

export async function sendDownloadEmail(
  message: DownloadEmail,
  webhookUrl: string | undefined,
  from: string | undefined,
  fetchImpl: typeof fetch = fetch,
): Promise<{ sent: boolean; reason?: string }> {
  if (!message.to) return { sent: false, reason: "missing_email" };
  if (!webhookUrl) return { sent: false, reason: "ORDER_EMAIL_WEBHOOK_URL unset" };
  const response = await fetchImpl(webhookUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      from: from || "Pixelated Objects <hello@elevatedm.ca>",
      to: message.to,
      subject: message.subject,
      text: message.text,
      downloads: message.downloadUrls,
    }),
  });
  if (!response.ok) throw new Error(`Email webhook returned ${response.status}`);
  return { sent: true };
}
