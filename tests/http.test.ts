import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Connection, request } from "../src/salesforce/http";

const connection: Connection = { host: "acme.my.salesforce.com", getSessionId: async () => "SID" };

/** Each fetch call takes the next reply; the last one repeats. */
const replies = (...list: (Response | Error)[]) => {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => {
    const reply = list.length > 1 ? list.shift()! : list[0]!;
    if (reply instanceof Error) throw reply;
    return reply.clone();
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
};
const reply = (status: number, body = "") => new Response(body, { status });
const error = (code: string, status: number) =>
  reply(status, JSON.stringify([{ errorCode: code, message: "msg" }]));

/** Run a request to the end, skipping the retry delays. */
async function settle(promise: Promise<Response>) {
  const settled = promise.then(
    (response) => ({ status: response.status, message: "" }),
    (e: Error) => ({ status: -1, message: e.message }),
  );
  await vi.runAllTimersAsync();
  return settled;
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("request", () => {
  it("calls the org with a bearer token and no cookies", async () => {
    const fetch = replies(reply(200));
    await settle(request(connection, "/services/data/"));
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe("https://acme.my.salesforce.com/services/data/");
    expect(new Headers(init.headers).get("Authorization")).toBe("Bearer SID");
    expect(init.credentials).toBe("omit");
  });

  it.each([
    ["server error", reply(503)],
    ["network error", new TypeError("Failed to fetch")],
  ])("repeats a read after a %s", async (_, failure) => {
    const fetch = replies(failure, failure, reply(200));
    expect(await settle(request(connection, "/x"))).toMatchObject({ status: 200 });
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("gives up after 3 retries", async () => {
    const fetch = replies(new TypeError("Failed to fetch"));
    const result = await settle(request(connection, "/x"));
    expect(result.message).toContain("Could not reach Salesforce");
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it.each(["POST", "PUT", "PATCH"])("never repeats a failed %s", async (method) => {
    for (const failure of [reply(503), new TypeError("Failed to fetch")]) {
      const fetch = replies(failure);
      await settle(request(connection, "/x", { method }));
      expect(fetch).toHaveBeenCalledTimes(1);
    }
  });

  it("does not repeat a read Salesforce refused", async () => {
    const fetch = replies(error("MALFORMED_QUERY", 400));
    expect((await settle(request(connection, "/x"))).message).toBe("MALFORMED_QUERY: msg");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("repeats a 401 once with a newer session, writes included", async () => {
    const sessions = ["OLD", "NEW"];
    const fetch = replies(reply(401), reply(201));
    const relogged = { ...connection, getSessionId: async () => sessions.shift()! };
    expect(await settle(request(relogged, "/x", { method: "POST" }))).toMatchObject({ status: 201 });
    const [, init] = fetch.mock.calls[1]!;
    expect(new Headers(init.headers).get("Authorization")).toBe("Bearer NEW");
  });

  it("explains a rejected session without repeating the call", async () => {
    const fetch = replies(error("INVALID_SESSION_ID", 401));
    const { message } = await settle(request(connection, "/x"));
    expect(message).toContain("Log in to Salesforce");
    expect(message).toContain("API Access Control");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("sends nothing when logged out", async () => {
    const fetch = replies(reply(200));
    const loggedOut = { ...connection, getSessionId: async () => null };
    expect((await settle(request(loggedOut, "/x"))).message).toContain("not logged in");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("adds a hint when API access is off", async () => {
    replies(error("API_CURRENTLY_DISABLED", 403));
    expect((await settle(request(connection, "/x"))).message).toContain("'API Enabled' permission");
  });

  it("falls back to the raw body", async () => {
    replies(reply(404, "<html>gone</html>"));
    expect((await settle(request(connection, "/x"))).message).toBe("HTTP 404: <html>gone</html>");
  });
});
