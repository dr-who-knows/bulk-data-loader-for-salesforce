/*
 * Bulk API 1.0 endpoints, under /services/async. A job's data is in batches.
 * Salesforce answers in JSON for a JSON job and in XML for any other.
 */
import { type Connection, request } from "./http";
import { xmlFields } from "./xml";

export interface BulkV1Job {
  state: "Open" | "Closed" | "Aborted" | "Failed";
  /** "CSV", "XML", "JSON" or a zip of one of them. */
  contentType: string;
  numberRecordsProcessed: number;
  numberRecordsFailed: number;
  numberBatchesQueued: number;
  numberBatchesInProgress: number;
  numberBatchesFailed: number;
}

export interface BulkV1Batch {
  id: string;
  state: "Queued" | "InProgress" | "Completed" | "Failed" | "NotProcessed";
  numberRecordsProcessed: number;
}

type Fields = Record<string, unknown>;

const isJson = (text: string) => /^\s*[{[]/.test(text);

function toJob(fields: Fields): BulkV1Job {
  const count = (name: string) => Number(fields[name] ?? 0);
  return {
    state: fields.state as BulkV1Job["state"],
    contentType: String(fields.contentType),
    numberRecordsProcessed: count("numberRecordsProcessed"),
    numberRecordsFailed: count("numberRecordsFailed"),
    numberBatchesQueued: count("numberBatchesQueued"),
    numberBatchesInProgress: count("numberBatchesInProgress"),
    numberBatchesFailed: count("numberBatchesFailed"),
  };
}

const toBatch = (fields: Fields): BulkV1Batch => ({
  id: String(fields.id),
  state: fields.state as BulkV1Batch["state"],
  numberRecordsProcessed: Number(fields.numberRecordsProcessed ?? 0),
});

/** `version` as in "66.0". */
export function bulkV1Api(connection: Connection, version: string) {
  const base = `/services/async/${version}/job`;
  const get = (path: string) => request(connection, `${base}/${path}`);
  const text = async (path: string) => (await get(path)).text();

  return {
    async getJob(jobId: string): Promise<BulkV1Job> {
      const body = await text(jobId);
      return toJob(isJson(body) ? JSON.parse(body) : xmlFields(body));
    },
    /** The request has to be in the job's own format when that is JSON. */
    async abortJob(jobId: string, contentType?: string): Promise<void> {
      const json = contentType === "JSON";
      await request(connection, `${base}/${jobId}`, {
        method: "POST",
        headers: { "Content-Type": `application/${json ? "json" : "xml"}; charset=UTF-8` },
        body: json
          ? JSON.stringify({ state: "Aborted" })
          : '<?xml version="1.0" encoding="UTF-8"?>' +
            '<jobInfo xmlns="http://www.force.com/2009/06/asyncapi/dataload">' +
            "<state>Aborted</state></jobInfo>",
      });
    },
    async listBatches(jobId: string): Promise<BulkV1Batch[]> {
      const body = await text(`${jobId}/batch`);
      if (isJson(body)) return JSON.parse(body).batchInfo.map(toBatch);
      const batches = body.matchAll(/<batchInfo>([\s\S]*?)<\/batchInfo>/g);
      return [...batches].map(([, batch]) => toBatch(xmlFields(batch!)));
    },
    /** What was uploaded in a batch, left unread. */
    batchRequest: (jobId: string, batchId: string) => get(`${jobId}/batch/${batchId}/request`),
    /** What became of each row of a load batch, in the order uploaded. Left unread. */
    batchResult: (jobId: string, batchId: string) => get(`${jobId}/batch/${batchId}/result`),
    /** A query batch has its records in one or more result files. */
    async resultIds(jobId: string, batchId: string): Promise<string[]> {
      const body = await text(`${jobId}/batch/${batchId}/result`);
      if (isJson(body)) return JSON.parse(body);
      return [...body.matchAll(/<result>([^<]*)<\/result>/g)].map(([, id]) => id!);
    },
    queryResult: (jobId: string, batchId: string, resultId: string) =>
      get(`${jobId}/batch/${batchId}/result/${resultId}`),
  };
}

export type BulkV1Api = ReturnType<typeof bulkV1Api>;
