import { afterEach, describe, expect, it, vi } from "vitest";
import { type HistoryJob, jobHistory } from "../src/jobs/history";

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
