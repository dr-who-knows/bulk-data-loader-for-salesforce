import { browser } from "wxt/browser";

/** Read on every request, so a fresh login is picked up and nothing is stored. */
export async function getSessionId(host: string): Promise<string | null> {
  const cookie = await browser.cookies.get({ url: `https://${host}`, name: "sid" });
  return cookie?.value ?? null;
}
