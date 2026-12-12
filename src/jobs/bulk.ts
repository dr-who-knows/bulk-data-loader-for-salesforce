import { resultPages } from "../export/run";
import type { Connection } from "../salesforce/http";
import { ingestApi, type ResultKind } from "../salesforce/ingest";
import type { JobInfo } from "../salesforce/list";
import { queryApi } from "../salesforce/query";
import type { HistoryJob } from "./history";

export type BulkVersion = "1.0" | "2.0";

/** The Bulk API behind each type of job listed; other types, such as BigObject jobs, are left out. */
export const BULK_VERSIONS: Record<string, BulkVersion> = {
  V2Ingest: "2.0",
  V2Query: "2.0",
  Classic: "1.0",
};

export const bulkVersion = (job: HistoryJob) => BULK_VERSIONS[job.jobType]!;

/**
 * What the app does with a listed job. Both Bulk APIs fit it, so only the calls behind it differ.
 * What the app cannot do with a version yet is left out.
 */
export interface BulkApi {
  /** A job's state tells when it is finished, so it can be followed until then. */
  stateShowsFinish: boolean;
  /** The job's current state and record counts. */
  getJob: (job: HistoryJob) => Promise<Partial<JobInfo>>;
  abortJob?: (job: HistoryJob) => Promise<unknown>;
  /** One result file of a load, as CSV. */
  loadResults?: (job: HistoryJob, kind: ResultKind) => Promise<Response>;
  /** The records of an export, as pages of CSV. */
  exportResults?: (job: HistoryJob, onRecords: (count: number) => void) => AsyncIterable<Response>;
}

/** Bulk API 2.0, where loads and exports have their own endpoints. */
function bulkV2(connection: Connection, apiPath: string): Required<BulkApi> {
  const ingest = ingestApi(connection, apiPath);
  const query = queryApi(connection, apiPath);
  const endpoints = (job: HistoryJob) => (job.kind === "load" ? ingest : query);
  return {
    stateShowsFinish: true,
    getJob: (job) => endpoints(job).getJob(job.id),
    abortJob: (job) => endpoints(job).abortJob(job.id),
    loadResults: (job, kind) => ingest.getResults(job.id, kind),
    exportResults(job, onRecords) {
      // Salesforce only serves them to the API version that ran the query.
      const own = queryApi(connection, `/services/data/v${job.apiVersion.toFixed(1)}`);
      return resultPages(own, job.id, onRecords);
    },
  };
}

/**
 * Bulk API 1.0. Its jobs are only read so far, and through the 2.0 lookup.
 * Its own calls, to /services/async, belong here.
 */
function bulkV1(connection: Connection, apiPath: string): BulkApi {
  return { stateShowsFinish: false, getJob: bulkV2(connection, apiPath).getJob };
}

export const bulkApis = (connection: Connection, apiPath: string): Record<BulkVersion, BulkApi> => ({
  "1.0": bulkV1(connection, apiPath),
  "2.0": bulkV2(connection, apiPath),
});
