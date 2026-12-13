import { afterEach, describe, expect, it, vi } from "vitest";
import { bulkV1State } from "../src/jobs/bulk";
import { bulkV1ExportResults, bulkV1LoadFile } from "../src/jobs/bulkV1Results";
import { bulkV1Api, type BulkV1Job } from "../src/salesforce/bulkV1";
import { request } from "../src/salesforce/http";
import { writeCsvParts } from "../src/ui/saveCsv";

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

async function saved(parts: AsyncIterable<Response>) {
  const chunks: BlobPart[] = [];
  const out = new WritableStream<Uint8Array>({ write: (c) => void chunks.push(c as BlobPart) });
  await writeCsvParts(out, parts);
  return new Blob(chunks).text();
}

const xml = (root: string, content: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><${root} xmlns="http://www.force.com/2009/06/asyncapi/dataload">${content}</${root}>`;

const batches = (...list: [id: string, state: string, processed: number][]) =>
  xml(
    "batchInfoList",
    list
      .map(
        ([id, state, processed]) =>
          `<batchInfo><id>${id}</id><state>${state}</state>` +
          `<numberRecordsProcessed>${processed}</numberRecordsProcessed></batchInfo>`,
      )
      .join(""),
  );

const RESULT_HEADER = '"Id","Success","Created","Error"\n';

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

  it("reads JSON jobs, batches and result lists", async () => {
    serve({
      [base]: JSON.stringify({ state: "Open", contentType: "JSON", numberRecordsProcessed: 3 }),
      [`${base}/batch`]: JSON.stringify({ batchInfo: [{ id: "B", state: "Completed" }] }),
      [`${base}/batch/B/result`]: '["R1","R2"]',
    });
    expect(await api.getJob("J")).toMatchObject({ contentType: "JSON", numberRecordsProcessed: 3 });
    expect(await api.listBatches("J")).toEqual([
      { id: "B", state: "Completed", numberRecordsProcessed: 0 },
    ]);
    expect(await api.resultIds("J", "B")).toEqual(["R1", "R2"]);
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

describe("load results", () => {
  const routes = {
    [`${base}/batch`]: batches(["B1", "Completed", 2], ["B2", "NotProcessed", 0]),
    [`${base}/batch/B1/request`]: '"Name","Note"\n"Ann","a, b"\n"Bo","two\nlines"\n',
    [`${base}/batch/B1/result`]:
      RESULT_HEADER + '"001A","true","true",""\n"","false","false","BAD:no --"\n',
    [`${base}/batch/B2/request`]: '"Name","Note"\n"Cy",""\n',
  };

  it.each([
    ["successfulResults", 'sf__Id,sf__Created,Name,Note\n001A,true,Ann,"a, b"\n'],
    ["failedResults", 'sf__Id,sf__Error,Name,Note\n,BAD:no --,Bo,"two\nlines"\n'],
    ["unprocessedrecords", "Name,Note\nCy,\n"],
  ] as const)("joins uploaded rows and outcomes: %s", async (kind, expected) => {
    serve(routes);
    expect(await saved(bulkV1LoadFile(api, "J", kind))).toBe(expected);
  });

  it.each([
    ["uploaded", 'Name,Note\nAnn,"a, b"\nBo,"two\nlines"\nCy,\n'],
    ["results", 'Id,Success,Created,Error\n001A,true,true,\n,false,false,BAD:no --\n,,,\n'],
  ] as const)("can leave them unjoined, still line for line: %s", async (file, expected) => {
    serve(routes);
    expect(await saved(bulkV1LoadFile(api, "J", file))).toBe(expected);
  });

  it("leaves unprocessed what a failed batch did not reach", async () => {
    serve({
      [`${base}/batch`]: batches(["B1", "Failed", 1]),
      [`${base}/batch/B1/request`]: "Id\n1\n2\n",
      [`${base}/batch/B1/result`]: RESULT_HEADER + '"001A","true","false",""\n',
    });
    expect(await saved(bulkV1LoadFile(api, "J", "unprocessedrecords"))).toBe("Id\n2\n");
  });

  it.each(['"001A","true","true",""\n', '"1","true","true",""\n'.repeat(3)])(
    "refuses to match rows when the counts differ",
    async (outcomes) => {
      serve({
        [`${base}/batch`]: batches(["B1", "Completed", 2]),
        [`${base}/batch/B1/request`]: "Name\nAnn\nBo\n",
        [`${base}/batch/B1/result`]: RESULT_HEADER + outcomes,
      });
      await expect(saved(bulkV1LoadFile(api, "J", "successfulResults"))).rejects.toThrow(
        "cannot be matched",
      );
    },
  );

  it("refuses batches with different columns", async () => {
    serve({
      [`${base}/batch`]: batches(["B1", "NotProcessed", 0], ["B2", "NotProcessed", 0]),
      [`${base}/batch/B1/request`]: "Name\nAnn\n",
      [`${base}/batch/B2/request`]: "Email\na@b.c\n",
    });
    await expect(saved(bulkV1LoadFile(api, "J", "unprocessedrecords"))).rejects.toThrow(
      "different columns",
    );
  });
});

describe("export results", () => {
  it("puts every result file of finished batches into one, and counts the records", async () => {
    const list = (...ids: string[]) =>
      xml("result-list", ids.map((id) => `<result>${id}</result>`).join(""));
    const many = Array.from({ length: 10_001 }, (_, i) => `"${i}"\n`).join("");
    serve({
      [`${base}/batch`]: batches(["Q", "NotProcessed", 0], ["B1", "Completed", 0], ["B2", "Completed", 0]),
      [`${base}/batch/B1/result`]: list("R0"),
      [`${base}/batch/B1/result/R0`]: "Records not found for this query",
      [`${base}/batch/B2/result`]: list("R1", "R2"),
      [`${base}/batch/B2/result/R1`]: `"Id"\n${many}`,
      [`${base}/batch/B2/result/R2`]: '"Id"\n"last"\n',
    });
    let records = 0;
    const file = await saved(bulkV1ExportResults(api, "J", (n) => (records += n)));
    const lines = file.trimEnd().split("\n");
    expect(records).toBe(10_002);
    expect(lines).toHaveLength(10_003);
    expect([lines[0], lines[1], lines.at(-1)]).toEqual(["Id", "0", "last"]);
  });
});
