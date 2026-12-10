import { describe, expect, it, vi } from "vitest";
import { resultPages, runQuery } from "../src/export/run";
import { type QueryApi, queryApi, type QueryJob } from "../src/salesforce/query";

const job = (state: QueryJob["state"]): QueryJob => ({ id: "750", object: "Account", state });

const page = (locator: string | null, records: number) =>
  new Response("Id\n", {
    headers: {
      ...(locator !== null && { "Sforce-Locator": locator }),
      "Sforce-NumberOfRecords": String(records),
    },
  });

/** An api that serves these result pages in turn. */
const serving = (...pages: Response[]) => {
  const getResults = vi.fn(async (_jobId: string, _locator: string) => pages.shift()!);
  return { api: { getResults } as unknown as QueryApi, getResults };
};

async function readAll(api: QueryApi) {
  const counts: number[] = [];
  for await (const _ of resultPages(api, "750", (count) => counts.push(count)));
  return counts;
}

describe("runQuery", () => {
  it("polls until the job is finished", async () => {
    const states: QueryJob["state"][] = ["InProgress", "JobComplete"];
    const api = {
      createJob: async () => job("UploadComplete"),
      getJob: async () => job(states.shift()!),
    } as unknown as QueryApi;
    const seen: string[] = [];
    const done = await runQuery(api, "SELECT Id FROM Account", false, {
      pollMs: 0,
      onUpdate: (j) => seen.push(j.state),
    });
    expect(done.state).toBe("JobComplete");
    expect(seen).toEqual(["UploadComplete", "InProgress", "JobComplete"]);
  });
});

describe("resultPages", () => {
  it("follows the locator until Salesforce says null", async () => {
    const { api, getResults } = serving(page("abc", 2), page("def", 2), page("null", 1));
    expect(await readAll(api)).toEqual([2, 2, 1]);
    expect(getResults.mock.calls.map((c) => c[1])).toEqual(["", "abc", "def"]);
  });

  it("fails rather than stop early when the locator is missing", async () => {
    const { api } = serving(page(null, 2));
    await expect(readAll(api)).rejects.toThrow("whether more results follow");
  });
});

describe("queryApi", () => {
  it("asks for deleted records with queryAll and passes the locator on", async () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response("{}"));
    vi.stubGlobal("fetch", fetch);
    const api = queryApi({ host: "a.my.salesforce.com", getSessionId: async () => "s" }, "/v");

    await api.createJob("SELECT Id FROM Account", false);
    await api.createJob("SELECT Id FROM Account", true);
    await api.getResults("750", "a+b=");

    const operations = fetch.mock.calls.slice(0, 2).map((c) => JSON.parse(String(c[1].body)));
    expect(operations.map((o) => o.operation)).toEqual(["query", "queryAll"]);
    expect(fetch.mock.calls[2]![0]).toBe(
      "https://a.my.salesforce.com/v/jobs/query/750/results?locator=a%2Bb%3D",
    );
    vi.unstubAllGlobals();
  });
});
