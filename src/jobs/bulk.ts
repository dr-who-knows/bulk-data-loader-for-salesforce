import { resultPages } from "../export/run";
import { bulkV1Api, type BulkV1Job } from "../salesforce/bulkV1";
import type { Connection } from "../salesforce/http";
import { ingestApi, type ResultKind } from "../salesforce/ingest";
import type { JobInfo } from "../salesforce/list";
import type { JobState } from "../salesforce/poll";
import { queryApi } from "../salesforce/query";
import { bulkV1ExportResults, bulkV1LoadFile } from "./bulkV1Results";
import type { HistoryJob } from "./history";

export type BulkVersion = "1.0" | "2.0";

/** The Bulk API behind each type of job listed; other types, such as BigObject jobs, are left out. */
export const BULK_VERSIONS: Record<string, BulkVersion> = {
  V2Ingest: "2.0",
  V2Query: "2.0",
  Classic: "1.0",
};

export const bulkVersion = (job: HistoryJob) => BULK_VERSIONS[job.jobType]!;

/** What the app does with a listed job. Both Bulk APIs fit it, so only the calls behind it differ. */
export interface BulkApi {
  /** The job's current state and record counts. */
  getJob: (job: HistoryJob) => Promise<Partial<JobInfo>>;
  abortJob: (job: HistoryJob) => Promise<unknown>;
  /** One result file of a load, as pieces of CSV. */
  loadResults: (job: HistoryJob, kind: ResultKind) => AsyncIterable<Response>;
  /** A load's uploaded rows or their results, where Salesforce keeps the two apart. */
  separateFile?: (job: HistoryJob, file: "uploaded" | "results") => AsyncIterable<Response>;
  /** The records of an export, as pieces of CSV. */
  exportResults: (job: HistoryJob, onRecords: (count: number) => void) => AsyncIterable<Response>;
}

/** Bulk API 2.0, where loads and exports have their own endpoints. */
function bulkV2(connection: Connection, apiPath: string): BulkApi {
  const ingest = ingestApi(connection, apiPath);
  const query = queryApi(connection, apiPath);
  const endpoints = (job: HistoryJob) => (job.kind === "load" ? ingest : query);
  return {
    getJob: (job) => endpoints(job).getJob(job.id),
    abortJob: (job) => endpoints(job).abortJob(job.id),
    async *loadResults(job, kind) {
      yield await ingest.getResults(job.id, kind);
    },
    exportResults(job, onRecords) {
      // Salesforce only serves them to the API version that ran the query.
      const own = queryApi(connection, `/services/data/v${job.apiVersion.toFixed(1)}`);
      return resultPages(own, job.id, onRecords);
    },
  };
}

/**
 * A 1.0 job says Closed once it takes no more data, so whether it is finished
 * shows in its batches.
 */
export function bulkV1State(job: BulkV1Job): JobState {
  if (job.state === "Open" || job.state === "Failed") return job.state;
  // After an abort, the batches already running still finish.
  if (job.numberBatchesQueued + job.numberBatchesInProgress > 0) return "InProgress";
  if (job.state === "Aborted") return "Aborted";
  return job.numberBatchesFailed > 0 ? "Failed" : "JobComplete";
}

/** Bulk API 1.0, where a job's data is in batches. */
function bulkV1(connection: Connection): BulkApi {
  // Asked with the job's own API version, which is sure to know it.
  const api = (job: HistoryJob) => bulkV1Api(connection, job.apiVersion.toFixed(1));
  return {
    async getJob(job) {
      const read = await api(job).getJob(job.id);
      const { contentType, numberRecordsProcessed, numberRecordsFailed } = read;
      return {
        state: bulkV1State(read),
        contentType,
        numberRecordsProcessed,
        numberRecordsFailed,
      };
    },
    abortJob: (job) => api(job).abortJob(job.id, job.contentType),
    loadResults: (job, kind) => bulkV1LoadFile(api(job), job.id, kind),
    separateFile: (job, file) => bulkV1LoadFile(api(job), job.id, file),
    exportResults: (job, onRecords) => bulkV1ExportResults(api(job), job.id, onRecords),
  };
}

export const bulkApis = (connection: Connection, apiPath: string): Record<BulkVersion, BulkApi> => ({
  "1.0": bulkV1(connection),
  "2.0": bulkV2(connection, apiPath),
});
