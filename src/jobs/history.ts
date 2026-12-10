import { resultPages } from "../export/run";
import type { Connection } from "../salesforce/http";
import { ingestApi, type ResultKind } from "../salesforce/ingest";
import type { JobInfo } from "../salesforce/list";
import { queryApi } from "../salesforce/query";

export interface HistoryJob extends JobInfo {
  kind: "load" | "export";
}

/** The org's Bulk API 2.0 jobs, whoever or whatever started them. */
export function jobHistory(connection: Connection, apiPath: string) {
  const ingest = ingestApi(connection, apiPath);
  const query = queryApi(connection, apiPath);
  const apiFor = (job: HistoryJob) => (job.kind === "load" ? ingest : query);

  return {
    /** The newest jobs, with their record counts, and how many there are in all. */
    async latest(count: number): Promise<{ jobs: HistoryJob[]; total: number }> {
      const [loads, exports] = await Promise.all([ingest.listJobs(), query.listJobs()]);
      const all: HistoryJob[] = [
        ...loads.filter((j) => j.jobType === "V2Ingest").map((j) => ({ ...j, kind: "load" as const })),
        ...exports.filter((j) => j.jobType === "V2Query").map((j) => ({ ...j, kind: "export" as const })),
      ].sort((a, b) => b.createdDate.localeCompare(a.createdDate));

      const jobs = await Promise.all(
        all.slice(0, count).map(async (job) => {
          try {
            return { ...job, ...(await apiFor(job).getJob(job.id)) };
          } catch {
            return job; // Listed without counts rather than losing the whole page.
          }
        }),
      );
      return { jobs, total: all.length };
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
