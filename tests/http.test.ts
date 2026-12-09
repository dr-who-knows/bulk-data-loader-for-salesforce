import { afterEach, describe, expect, it, vi } from "vitest";
import { type Connection, request } from "../src/salesforce/http";

const connection: Connection = { host: "acme.my.salesforce.com", getSessionId: async () => "SID" };

const respond = (body: string, status: number) => {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response(body, { status }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
};

afterEach(() => vi.unstubAllGlobals());

describe("request", () => {
  it("calls the org with a bearer token and no cookies", async () => {
    const fetch = respond("{}", 200);
    await request(connection, "/services/data/");
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe("https://acme.my.salesforce.com/services/data/");
    expect(new Headers(init.headers).get("Authorization")).toBe("Bearer SID");
    expect(init.credentials).toBe("omit");
  });

  it("reports Salesforce error code and message", async () => {
    respond('[{"errorCode":"API_DISABLED_FOR_ORG","message":"API is disabled"}]', 403);
    await expect(request(connection, "/x")).rejects.toThrow("API_DISABLED_FOR_ORG: API is disabled");
  });

  it("falls back to the raw body", async () => {
    respond("<html>down</html>", 503);
    await expect(request(connection, "/x")).rejects.toThrow("HTTP 503: <html>down</html>");
  });

  it("asks to log in again on 401 or a missing session", async () => {
    respond("", 401);
    await expect(request(connection, "/x")).rejects.toThrow("Log in to Salesforce");
    const loggedOut = { ...connection, getSessionId: async () => null };
    await expect(request(loggedOut, "/x")).rejects.toThrow("Log in to Salesforce");
  });
});
