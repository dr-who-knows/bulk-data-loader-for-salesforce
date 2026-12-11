import { afterEach, describe, expect, it, vi } from "vitest";
import { formatWhen, type HistoryJob, jobHistory, jobTitle } from "../src/jobs/history";

const job = (id: string, jobType: string, createdDate: string) => ({
  id,
  jobType,
  createdDate,
  object: "Account",
  operation: "insert",
  state: "JobComplete",
  apiVersion: 66,
});

/** Serve JSON, or a 404, by the path after the host. */
function serve(routes: Record<string, unknown>) {
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const path = url.replace("https://a.my.salesforce.com", "");
    calls.push(`${init.method ?? "GET"} ${path}`);
    return path in routes
      ? new Response(JSON.stringify(routes[path]), {
          headers: { "Sforce-Locator": "null", "Sforce-NumberOfRecords": "3" },
        })
      : new Response("[]", { status: 404 });
  });
  return calls;
}

const history = jobHistory(
  { host: "a.my.salesforce.com", getSessionId: async () => "s" },
  "/services/data/v68.0",
);
const base = "/services/data/v68.0/jobs";

afterEach(() => vi.unstubAllGlobals());

describe("latest", () => {
  it("merges every page of both lists, newest first, with counts for those shown", async () => {
    const calls = serve({
      [`${base}/ingest?jobType=V2Ingest`]: {
        done: false,
        records: [job("L1", "V2Ingest", "2026-12-01"), job("OLD", "Classic", "2026-12-09")],
        nextRecordsUrl: `${base}/ingest?queryLocator=2`,
      },
      [`${base}/ingest?queryLocator=2`]: {
        done: true,
        records: [job("L2", "V2Ingest", "2026-12-03")],
      },
      [`${base}/query?jobType=V2Query`]: { done: true, records: [job("E1", "V2Query", "2026-12-02")] },
      [`${base}/ingest/L2`]: { numberRecordsProcessed: 7 },
      // E1's details are missing: it is still listed.
    });

    const { jobs, total } = await history.latest(2);
    expect(total).toBe(3);
    expect(jobs.map((j) => [j.id, j.kind, j.numberRecordsProcessed])).toEqual([
      ["L2", "load", 7],
      ["E1", "export", undefined],
    ]);
    expect(calls).not.toContain(`GET ${base}/ingest/L1`);
  });
});

describe("filtering", () => {
  const by = (id: string, jobType: string, createdById: string) => ({
    ...job(id, jobType, "2026-12-01"),
    createdById,
  });

  it("filters by kind and creator before taking the newest", async () => {
    serve({
      [`${base}/ingest?jobType=V2Ingest`]: {
        done: true,
        records: [by("L1", "V2Ingest", "me"), by("L2", "V2Ingest", "other")],
      },
      [`${base}/query?jobType=V2Query`]: { done: true, records: [by("E1", "V2Query", "me")] },
    });
    const ids = async (filter: Parameters<typeof history.latest>[1]) =>
      (await history.latest(25, filter)).jobs.map((j) => j.id);

    expect(await ids({})).toEqual(["L1", "L2", "E1"]);
    expect(await ids({ createdById: "me" })).toEqual(["L1", "E1"]);
    expect(await ids({ createdById: "me", kind: "load" })).toEqual(["L1"]);
    expect(await ids({ kind: "export" })).toEqual(["E1"]);
  });
});

describe("wording", () => {
  const titled = (kind: "load" | "export", operation: string) =>
    jobTitle({ kind, operation, object: "Lead" } as HistoryJob);

  it("names a job by what it does", () => {
    expect(titled("load", "hardDelete")).toBe("Hard delete Lead");
    expect(titled("export", "query")).toBe("Export Lead");
    expect(titled("export", "queryAll")).toBe("Export Lead with deleted");
  });

  it("says today and yesterday", () => {
    const now = new Date(2026, 0, 1, 12);
    const at = (...parts: [number, number, number]) => new Date(...parts, 8, 5).toISOString();
    expect(formatWhen(at(2026, 0, 1), now)).toMatch(/^Today /);
    expect(formatWhen(at(2025, 11, 31), now)).toMatch(/^Yesterday /);
    expect(formatWhen(at(2025, 11, 30), now)).not.toMatch(/day/);
  });
});

describe("actions", () => {
  const exportJob = { ...job("E1", "V2Query", "2026-12-02"), kind: "export" } as HistoryJob;

  it("fetches export results with the job's own API version", async () => {
    const calls = serve({ "/services/data/v66.0/jobs/query/E1/results": "Id" });
    let records = 0;
    for await (const _ of history.exportResults(exportJob, (n) => (records += n)));
    expect(records).toBe(3);
    expect(calls).toEqual(["GET /services/data/v66.0/jobs/query/E1/results"]);
  });

  it("aborts a job where its kind lives", async () => {
    const calls = serve({ [`${base}/query/E1`]: {}, [`${base}/ingest/L1`]: {} });
    await history.abort(exportJob);
    await history.abort({ ...exportJob, id: "L1", kind: "load" });
    expect(calls).toEqual([`PATCH ${base}/query/E1`, `PATCH ${base}/ingest/L1`]);
  });
});
