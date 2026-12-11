import { type Connection, request } from "./http";
import { listJobs } from "./list";
import type { JobState } from "./poll";

export interface QueryJob {
  id: string;
  /** The object the query reads from. */
  object: string;
  state: JobState;
  numberRecordsProcessed?: number;
  errorMessage?: string;
}

/** Bulk API 2.0 query endpoints. */
export function queryApi(connection: Connection, apiPath: string) {
  const base = `${apiPath}/jobs/query`;
  return {
    listJobs: () => listJobs(connection, `${base}?jobType=V2Query`),
    abortJob: async (jobId: string): Promise<void> => {
      await request(connection, `${base}/${jobId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ state: "Aborted" }),
      });
    },
    createJob: async (query: string, includeDeleted: boolean): Promise<QueryJob> => {
      const response = await request(connection, base, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          operation: includeDeleted ? "queryAll" : "query",
          query,
          contentType: "CSV",
          columnDelimiter: "COMMA",
          lineEnding: "LF",
        }),
      });
      return response.json();
    },
    getJob: async (jobId: string): Promise<QueryJob> =>
      (await request(connection, `${base}/${jobId}`)).json(),
    /** One page of CSV, left unread. `locator` is "" for the first page. */
    getResults: (jobId: string, locator: string): Promise<Response> => {
      const page = locator ? `?locator=${encodeURIComponent(locator)}` : "";
      return request(connection, `${base}/${jobId}/results${page}`);
    },
  };
}

export type QueryApi = ReturnType<typeof queryApi>;

/** A row of a query result: field values, parent records and child result sets. */
export type QueryRecord = Record<string, unknown>;

/** One batch of Query API results, numbers kept as Salesforce wrote them. */
export interface Batch {
  totalSize: number;
  done: boolean;
  records: QueryRecord[];
  nextRecordsUrl?: string;
}

export function parseBatch(text: string): Batch {
  const batch = JSON.parse(text, (_key, value, context) =>
    typeof value === "number" ? JSON.rawJSON(context.source) : value,
  );
  return { ...batch, totalSize: Number(batch.totalSize.rawJSON) };
}

/** The REST Query API: answers at once, at most 2,000 records at a time. */
export function restQueryApi(connection: Connection, apiPath: string) {
  const get = async (path: string): Promise<Batch> =>
    parseBatch(await (await request(connection, path)).text());
  return {
    first: (query: string, includeDeleted: boolean) =>
      get(`${apiPath}/${includeDeleted ? "queryAll" : "query"}?q=${encodeURIComponent(query)}`),
    /** The batch after this one, from its `nextRecordsUrl`. */
    more: get,
  };
}

export type RestQueryApi = ReturnType<typeof restQueryApi>;
