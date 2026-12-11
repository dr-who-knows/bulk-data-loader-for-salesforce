import { resultPages } from "../export/run";
import { OPERATIONS } from "../load/operations";
import type { Connection } from "../salesforce/http";
import { ingestApi, type Operation, type ResultKind } from "../salesforce/ingest";
import type { JobInfo } from "../salesforce/list";
import type { JobState } from "../salesforce/poll";
import { queryApi } from "../salesforce/query";

export interface HistoryJob extends JobInfo {
  kind: "load" | "export";
}

export interface HistoryFilter {
  kind?: HistoryJob["kind"];
  createdById?: string;
}

export const STATUS: Record<JobState, string> = {
  Open: "Waiting for data",
  UploadComplete: "Queued",
  InProgress: "Running",
  JobComplete: "Done",
  Failed: "Failed",
  Aborted: "Aborted",
};

/** "Upsert Contact", "Export Account". */
export function jobTitle({ kind, operation, object }: HistoryJob): string {
  if (kind === "export") {
    return `Export ${object}${operation === "queryAll" ? " with deleted" : ""}`;
  }
  return `${OPERATIONS[operation as Operation]?.label ?? operation} ${object}`;
}

/** "Today 08:17", "Yesterday 09:18", or the date and time. */
export function formatWhen(date: string, now = new Date()): string {
  const then = new Date(date);
  const time = then.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const daysAgo = (days: number) =>
    then.toDateString() ===
    new Date(now.getFullYear(), now.getMonth(), now.getDate() - days).toDateString();
  if (daysAgo(0)) return `Today ${time}`;
  if (daysAgo(1)) return `Yesterday ${time}`;
  return `${then.toLocaleDateString([], { day: "numeric", month: "short" })} ${time}`;
}

/** The org's Bulk API 2.0 jobs, whoever or whatever started them. */
export function jobHistory(connection: Connection, apiPath: string) {
  const ingest = ingestApi(connection, apiPath);
  const query = queryApi(connection, apiPath);
  const apiFor = (job: HistoryJob) => (job.kind === "load" ? ingest : query);

  /** The job with its current state and record counts. */
  async function details(job: HistoryJob): Promise<HistoryJob> {
    try {
      return { ...job, ...(await apiFor(job).getJob(job.id)) };
    } catch {
      return job; // Shown without counts rather than losing the whole page.
    }
  }

  return {
    details,

    /** The newest jobs that match, with their record counts, and how many match in all. */
    async latest(
      count: number,
      { kind, createdById }: HistoryFilter = {},
    ): Promise<{ jobs: HistoryJob[]; total: number }> {
      const [loads, exports] = await Promise.all([ingest.listJobs(), query.listJobs()]);
      const all: HistoryJob[] = [
        ...loads.filter((j) => j.jobType === "V2Ingest").map((j) => ({ ...j, kind: "load" as const })),
        ...exports.filter((j) => j.jobType === "V2Query").map((j) => ({ ...j, kind: "export" as const })),
      ]
        .filter((j) => !kind || j.kind === kind)
        .filter((j) => !createdById || j.createdById === createdById)
        .sort((a, b) => b.createdDate.localeCompare(a.createdDate));

      return { jobs: await Promise.all(all.slice(0, count).map(details)), total: all.length };
    },

    abort: (job: HistoryJob) => apiFor(job).abortJob(job.id),

    async *loadResults(job: HistoryJob, kind: ResultKind) {
      yield await ingest.getResults(job.id, kind);
    },

    exportResults(job: HistoryJob, onRecords: (count: number) => void) {
      // Salesforce only serves them to the API version that ran the query.
      const own = queryApi(connection, `/services/data/v${job.apiVersion.toFixed(1)}`);
      return resultPages(own, job.id, onRecords);
    },
  };
}
