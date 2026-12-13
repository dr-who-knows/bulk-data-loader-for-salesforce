import { afterEach, describe, expect, it, vi } from "vitest";
import { bulkV1State } from "../src/jobs/bulk";
import { bulkV1Api, type BulkV1Job } from "../src/salesforce/bulkV1";
import { request } from "../src/salesforce/http";

const connection = { host: "a.my.salesforce.com", getSessionId: async () => "SID" };
const api = bulkV1Api(connection, "66.0");
const base = "/services/async/66.0/job/J";

/** Serve text by the path after the host, and record the calls. */
function serve(routes: Record<string, string>, status = 200) {
  const calls: { path: string; init: RequestInit }[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const path = url.replace("https://a.my.salesforce.com", "");
    calls.push({ path, init });
    return path in routes
      ? new Response(routes[path], { status })
      : new Response("missing", { status: 404 });
  });
  return calls;
}

const xml = (root: string, content: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><${root} xmlns="http://www.force.com/2009/06/asyncapi/dataload">${content}</${root}>`;

afterEach(() => vi.unstubAllGlobals());

describe("calls", () => {
  it("reads a job from XML, with the session in the 1.0 header", async () => {
    const calls = serve({
      [base]: xml(
        "jobInfo",
        "<state>Closed</state><contentType>CSV</contentType>" +
          "<numberRecordsProcessed>12</numberRecordsProcessed><numberRecordsFailed>2</numberRecordsFailed>",
      ),
    });
    expect(await api.getJob("J")).toMatchObject({
      state: "Closed",
      contentType: "CSV",
      numberRecordsProcessed: 12,
      numberRecordsFailed: 2,
      numberBatchesQueued: 0,
    });
    const headers = new Headers(calls[0]!.init.headers);
    expect(headers.get("X-SFDC-Session")).toBe("SID");
    expect(headers.has("Authorization")).toBe(false);
  });

  it("reads a JSON job", async () => {
    serve({
      [base]: JSON.stringify({ state: "Open", contentType: "JSON", numberRecordsProcessed: 3 }),
    });
    expect(await api.getJob("J")).toMatchObject({ contentType: "JSON", numberRecordsProcessed: 3 });
  });

  it("aborts in the job's format", async () => {
    const calls = serve({ [base]: "" });
    await api.abortJob("J", "CSV");
    await api.abortJob("J", "JSON");
    expect(calls.map((c) => c.init.method)).toEqual(["POST", "POST"]);
    expect(calls[0]!.init.body).toContain("<state>Aborted</state>");
    expect(calls[1]!.init.body).toBe('{"state":"Aborted"}');
  });

  it.each([
    xml(
      "error",
      "<exceptionCode>InvalidSessionId</exceptionCode><exceptionMessage>Bad &amp; gone</exceptionMessage>",
    ),
    '{"exceptionCode":"InvalidSessionId","exceptionMessage":"Bad & gone"}',
  ])("explains a 1.0 error", async (body) => {
    serve({ [base]: body }, 400);
    await expect(request(connection, base)).rejects.toThrow(
      "InvalidSessionId: Bad & gone Log in to Salesforce",
    );
  });
});

describe("state", () => {
  const job = (state: BulkV1Job["state"], pending = 0, failed = 0) =>
    bulkV1State({
      state,
      numberBatchesQueued: 0,
      numberBatchesInProgress: pending,
      numberBatchesFailed: failed,
    } as BulkV1Job);

  it("is finished only when no batch is left", () => {
    expect(job("Open")).toBe("Open");
    expect(job("Closed", 1)).toBe("InProgress");
    expect(job("Closed")).toBe("JobComplete");
    expect(job("Closed", 0, 1)).toBe("Failed");
    expect(job("Aborted", 1)).toBe("InProgress");
    expect(job("Aborted")).toBe("Aborted");
    expect(job("Failed")).toBe("Failed");
  });
});
