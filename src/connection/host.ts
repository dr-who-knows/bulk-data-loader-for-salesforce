const API_HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)?\.my\.salesforce\.com$/;

export function isApiHost(host: string): boolean {
  return API_HOST.test(host);
}

/** The org's API host for any Lightning, Setup or My Domain page URL, else null. */
export function toApiHost(pageUrl: string): string | null {
  const url = URL.parse(pageUrl);
  if (url?.protocol !== "https:") return null;
  const host = url.hostname
    .replace(/\.lightning\.force\.com$/, ".my.salesforce.com")
    .replace(/\.my\.salesforce-setup\.com$/, ".my.salesforce.com");
  return isApiHost(host) ? host : null;
}
