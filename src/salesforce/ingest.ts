import { type Connection, request } from "./http";
import { listJobs } from "./list";
import type { JobState } from "./poll";

export type Operation = "insert" | "update" | "upsert" | "delete" | "hardDelete";

export interface Job {
  id: string;
  state: JobState;
  numberRecordsProcessed?: number;
  numberRecordsFailed?: number;
  errorMessage?: string;
}

export interface JobSpec {
  object: string;
  operation: Operation;
  /** For upsert: the field that identifies existing records. */
  externalIdFieldName?: string;
}

export type ResultKind = "successfulResults" | "failedResults" | "unprocessedrecords";

/** Bulk API 2.0 ingest endpoints. */
export function ingestApi(connection: Connection, apiPath: string) {
  const base = `${apiPath}/jobs/ingest`;
  const sendJson = async (method: string, path: string, body: object): Promise<Job> => {
    const response = await request(connection, path, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return response.json();
  };

  return {
    listJobs: () => listJobs(connection, `${base}?jobType=V2Ingest`),
    createJob: (spec: JobSpec) =>
      sendJson("POST", base, {
        ...spec,
        contentType: "CSV",
        columnDelimiter: "COMMA",
        lineEnding: "LF",
      }),
    uploadData: async (jobId: string, csv: Blob): Promise<void> => {
      await request(connection, `${base}/${jobId}/batches`, {
        method: "PUT",
        headers: { "Content-Type": "text/csv" },
        body: csv,
      });
    },
    completeUpload: (jobId: string) =>
      sendJson("PATCH", `${base}/${jobId}`, { state: "UploadComplete" }),
    abortJob: (jobId: string) => sendJson("PATCH", `${base}/${jobId}`, { state: "Aborted" }),
    getJob: async (jobId: string): Promise<Job> =>
      (await request(connection, `${base}/${jobId}`)).json(),
    /** A CSV response, left unread so that large files can be streamed. */
    getResults: (jobId: string, kind: ResultKind): Promise<Response> =>
      request(connection, `${base}/${jobId}/${kind}`),
  };
}

export type IngestApi = ReturnType<typeof ingestApi>;
