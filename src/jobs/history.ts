import { resultPages } from "../export/run";
import { OPERATIONS } from "../load/operations";
import type { Connection } from "../salesforce/http";
import { ingestApi, type Operation, type ResultKind } from "../salesforce/ingest";
import type { JobInfo } from "../salesforce/list";
import { isFinished, type JobState } from "../salesforce/poll";
import { queryApi } from "../salesforce/query";
import { getUserNames } from "../salesforce/user";
import { dayKey, type DayRange } from "./days";

export interface HistoryJob extends JobInfo {
  kind: "load" | "export";
}

/** The Bulk API behind each type of job listed; other types, such as BigObject jobs, are left out. */
const BULK_VERSIONS: Record<string, string> = { V2Ingest: "2.0", V2Query: "2.0", Classic: "1.0" };

export const bulkVersion = (job: HistoryJob) => BULK_VERSIONS[job.jobType]!;
export const isClassic = (job: HistoryJob) => job.jobType === "Classic";

export interface HistoryFilter {
  kind?: HistoryJob["kind"];
  createdById?: string;
  /** Days the job was started on, in local time. */
  days?: DayRange;
}

export function filterJobs(jobs: HistoryJob[], { kind, createdById, days }: HistoryFilter) {
  return jobs.filter((job) => {
    const day = days && dayKey(new Date(job.createdDate));
    return (
      (!kind || job.kind === kind) &&
      (!createdById || job.createdById === createdById) &&
      (!days || (day! >= days.from && day! <= days.to))
    );
  });
}

export const STATUS: Record<JobState, string> = {
  Open: "Waiting for data",
  UploadComplete: "Queued",
  InProgress: "Running",
  JobComplete: "Done",
  Failed: "Failed",
  Aborted: "Aborted",
  Closed: "Closed",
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

/** The org's Bulk API jobs, whoever or whatever started them. */
export function jobHistory(connection: Connection, apiPath: string) {
  const ingest = ingestApi(connection, apiPath);
  const query = queryApi(connection, apiPath);
  const apiFor = (job: HistoryJob) => (job.kind === "load" ? ingest : query);

  // A finished job never changes, and names rarely do, so each is read once.
  // A 1.0 job's state does not say whether it is finished, so it is read once for each list.
  const finished = new Map<string, HistoryJob>();
  const names = new Map<string, string>();

  return {
    /** The job with its current state and record counts. */
    async details(job: HistoryJob): Promise<HistoryJob> {
      const known = finished.get(job.id);
      if (known) return known;
      try {
        const read = { ...job, ...(await apiFor(job).getJob(job.id)) };
        if (isClassic(read) || isFinished(read)) finished.set(job.id, read);
        return read;
      } catch {
        return job; // Shown without counts rather than losing the whole page.
      }
    },

    /** Every job, newest first, without record counts. */
    async list(): Promise<HistoryJob[]> {
      const [loads, exports] = await Promise.all([ingest.listJobs(), query.listJobs()]);
      for (const [id, job] of finished) if (isClassic(job)) finished.delete(id);
      // By ID: a 1.0 job may be on both lists, so what it does tells its kind.
      const jobs = new Map<string, HistoryJob>();
      for (const job of [...loads, ...exports]) {
        if (!(job.jobType in BULK_VERSIONS)) continue;
        const kind = job.operation.startsWith("query") ? "export" : "load";
        jobs.set(job.id, { ...job, kind });
      }
      return [...jobs.values()].sort((a, b) => b.createdDate.localeCompare(a.createdDate));
    },

    /** The names of the users who started these jobs, by ID. */
    async userNames(jobs: HistoryJob[]): Promise<Map<string, string>> {
      const unknown = [...new Set(jobs.map((j) => j.createdById))].filter((id) => !names.has(id));
      for (const [id, name] of await getUserNames(connection, apiPath, unknown)) names.set(id, name);
      return new Map(names);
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
