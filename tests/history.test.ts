import { afterEach, describe, expect, it, vi } from "vitest";
import { calendarDays, keptDays } from "../src/jobs/days";
import { filterJobs, formatWhen, type HistoryJob, jobHistory, jobTitle } from "../src/jobs/history";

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

describe("list", () => {
  it("merges every page of both lists, newest first, without asking for counts", async () => {
    const exported = { ...job("E1", "V2Query", "2026-12-02"), operation: "query" };
    // A Bulk API 1.0 export, on both lists.
    const oldExport = { ...job("C1", "Classic", "2026-11-30"), operation: "query" };
    const calls = serve({
      [`${base}/ingest`]: {
        done: false,
        records: [job("L1", "V2Ingest", "2026-12-01"), job("BIG", "BigObjectIngest", "2026-12-09")],
        nextRecordsUrl: `${base}/ingest?queryLocator=2`,
      },
      [`${base}/ingest?queryLocator=2`]: {
        done: true,
        records: [job("L2", "V2Ingest", "2026-12-03"), oldExport],
      },
      [`${base}/query`]: { done: true, records: [exported, oldExport] },
    });

    expect((await history.list()).map((j) => [j.id, j.kind])).toEqual([
      ["L2", "load"],
      ["E1", "export"],
      ["L1", "load"],
      ["C1", "export"],
    ]);
    expect(calls).toHaveLength(3);
  });
});

describe("details", () => {
  const load = (id: string, state: string) =>
    ({ ...job(id, "V2Ingest", "2026-12-02"), kind: "load", state }) as HistoryJob;

  it("reads a finished job once and a running one every time", async () => {
    const calls = serve({
      [`${base}/ingest/D1`]: { state: "JobComplete", numberRecordsProcessed: 7 },
      [`${base}/ingest/R1`]: { state: "InProgress" },
    });
    for (let i = 0; i < 2; i++) {
      expect((await history.details(load("D1", "InProgress"))).numberRecordsProcessed).toBe(7);
      await history.details(load("R1", "InProgress"));
    }
    expect(calls.filter((c) => c.endsWith("D1"))).toHaveLength(1);
    expect(calls.filter((c) => c.endsWith("R1"))).toHaveLength(2);
  });

  it("reads a Bulk API 1.0 job once for each list", async () => {
    const old = { ...load("C2", "Closed"), jobType: "Classic" };
    const calls = serve({
      [`${base}/ingest/C2`]: { state: "Closed" },
      [`${base}/ingest`]: { done: true, records: [] },
      [`${base}/query`]: { done: true, records: [] },
    });
    const reads = () => calls.filter((c) => c.endsWith("C2")).length;

    await history.details(old);
    await history.details(old);
    expect(reads()).toBe(1);

    await history.list();
    await history.details(old);
    expect(reads()).toBe(2);
  });

  it("keeps a job whose counts cannot be read, and asks again", async () => {
    const calls = serve({});
    const missing = load("M1", "JobComplete");
    expect(await history.details(missing)).toEqual(missing);
    await history.details(missing);
    expect(calls).toHaveLength(2);
  });
});

describe("user names", () => {
  it("asks only for users not yet known", async () => {
    const soql = (ids: string) =>
      `/services/data/v68.0/query?q=${encodeURIComponent(`SELECT Id, Name FROM User WHERE Id IN (${ids})`)}`;
    const a = "005000000000001";
    const b = "005000000000002";
    const calls = serve({
      [soql(`'${a}'`)]: { records: [{ Id: a, Name: "Ann" }] },
      [soql(`'${b}'`)]: { records: [{ Id: b, Name: "Bo" }] },
    });
    const by = (createdById: string) => ({ createdById }) as HistoryJob;

    await history.userNames([by(a), by(a)]);
    const names = await history.userNames([by(a), by(b)]);
    expect([...names.values()]).toEqual(["Ann", "Bo"]);
    expect(calls).toHaveLength(2);
  });
});

describe("filtering", () => {
  const by = (id: string, kind: string, createdById: string, day: number) =>
    ({ id, kind, createdById, createdDate: new Date(2026, 11, day, 23, 30).toISOString() }) as HistoryJob;
  const jobs = [by("L1", "load", "me", 11), by("L2", "load", "other", 10), by("E1", "export", "me", 9)];
  const ids = (filter: Parameters<typeof filterJobs>[1]) => filterJobs(jobs, filter).map((j) => j.id);

  it("filters by kind and creator", () => {
    expect(ids({})).toEqual(["L1", "L2", "E1"]);
    expect(ids({ createdById: "me" })).toEqual(["L1", "E1"]);
    expect(ids({ createdById: "me", kind: "load" })).toEqual(["L1"]);
    expect(ids({ kind: "export" })).toEqual(["E1"]);
  });

  it("filters by the local day a job was started, both ends included", () => {
    expect(ids({ days: { from: "2026-12-10", to: "2026-12-10" } })).toEqual(["L2"]);
    expect(ids({ days: { from: "2026-12-09", to: "2026-12-10" } })).toEqual(["L2", "E1"]);
  });
});

describe("calendar", () => {
  it("lets the last 7 days be picked", () => {
    expect(keptDays(new Date(2026, 11, 11, 15))).toEqual({ from: "2026-12-05", to: "2026-12-11" });
  });

  it("shows whole weeks of the month", () => {
    const days = calendarDays(new Date(2026, 11, 11));
    expect([days[0], days.at(-1), days.length]).toEqual(["2026-11-29", "2027-01-02", 35]);
  });

  it("reaches back a week when the days to pick start in the month before", () => {
    // 1 November 2026 is a Sunday, so the month alone would start on it.
    expect(calendarDays(new Date(2026, 10, 2))[0]).toBe("2026-10-25");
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
