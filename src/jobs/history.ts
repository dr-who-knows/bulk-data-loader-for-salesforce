import { OPERATIONS } from "../load/operations";
import type { Connection } from "../salesforce/http";
import { ingestApi, type Operation, type ResultKind } from "../salesforce/ingest";
import type { JobInfo } from "../salesforce/list";
import { isFinished, type JobState } from "../salesforce/poll";
import { queryApi } from "../salesforce/query";
import { getUserNames } from "../salesforce/user";
import { BULK_VERSIONS, bulkApis, bulkVersion } from "./bulk";
import { dayKey, type DayRange } from "./days";

export interface HistoryJob extends JobInfo {
  kind: "load" | "export";
}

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
  // Both versions are on these two lists. What is done with a job then depends on its version.
  const ingest = ingestApi(connection, apiPath);
  const query = queryApi(connection, apiPath);
  const apis = bulkApis(connection, apiPath);
  const apiFor = (job: HistoryJob) => apis[bulkVersion(job)];

  // A finished job never changes, and names rarely do, so each is read once.
  // Where the state does not tell whether a job is finished, it is read once for each list.
  const finished = new Map<string, HistoryJob>();
  const names = new Map<string, string>();

  return {
    apiFor,

    /** The job with its current state and record counts. */
    async details(job: HistoryJob): Promise<HistoryJob> {
      const known = finished.get(job.id);
      if (known) return known;
      try {
        const api = apiFor(job);
        const read = { ...job, ...(await api.getJob(job)) };
        if (!api.stateShowsFinish || isFinished(read)) finished.set(job.id, read);
        return read;
      } catch {
        return job; // Shown without counts rather than losing the whole page.
      }
    },

    /** Every job, newest first, without record counts. */
    async list(): Promise<HistoryJob[]> {
      const [loads, exports] = await Promise.all([ingest.listJobs(), query.listJobs()]);
      for (const [id, job] of finished) if (!apiFor(job).stateShowsFinish) finished.delete(id);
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

    // These three are offered only for jobs whose API has them.
    abort: (job: HistoryJob) => apiFor(job).abortJob!(job),

    async *loadResults(job: HistoryJob, kind: ResultKind) {
      yield await apiFor(job).loadResults!(job, kind);
    },

    exportResults: (job: HistoryJob, onRecords: (count: number) => void) =>
      apiFor(job).exportResults!(job, onRecords),
  };
}
