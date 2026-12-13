/*
 * Bulk API 1.0 endpoints, under /services/async.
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

/** `version` as in "66.0". */
export function bulkV1Api(connection: Connection, version: string) {
  const base = `/services/async/${version}/job`;

  return {
    async getJob(jobId: string): Promise<BulkV1Job> {
      const body = await (await request(connection, `${base}/${jobId}`)).text();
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
  };
}
