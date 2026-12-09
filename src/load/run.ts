import type { IngestApi, Job, JobSpec } from "../salesforce/ingest";
import type { Upload } from "./chunks";

const FINISHED: Job["state"][] = ["JobComplete", "Failed", "Aborted"];
const MAX_POLL_MS = 10_000;

export const isFinished = (job: Job) => FINISHED.includes(job.state);

/** Create one job, upload its data and wait for Salesforce to finish it. */
export async function runJob(
  api: IngestApi,
  spec: JobSpec,
  csv: Blob,
  { pollMs = 2000, onUpdate = (_job: Job) => {} } = {},
): Promise<Job> {
  const created = await api.createJob(spec);
  onUpdate(created);
  try {
    await api.uploadData(created.id, csv);
    onUpdate(await api.completeUpload(created.id));
  } catch (error) {
    await abortIfOpen(api, created.id, onUpdate);
    throw error;
  }

  let delay = pollMs;
  for (;;) {
    const job = await api.getJob(created.id);
    onUpdate(job);
    if (isFinished(job)) return job;
    await new Promise((resolve) => setTimeout(resolve, delay));
    delay = Math.min(delay * 1.5, MAX_POLL_MS);
  }
}

/**
 * Tidy up a half-uploaded job. A job that is no longer open was accepted by
 * Salesforce and is left alone. Failures here must not hide the original error.
 */
async function abortIfOpen(api: IngestApi, jobId: string, onUpdate: (job: Job) => void) {
  try {
    const job = await api.getJob(jobId);
    onUpdate(job.state === "Open" ? await api.abortJob(jobId) : job);
  } catch {
    // The job stays "Open" here and is reported as unconfirmed.
  }
}

export interface JobRun {
  job: Job;
  firstRow: number;
  lastRow: number;
  /** Salesforce accepted the data and will process, or has processed, it. */
  submitted: boolean;
}

export interface LoadResult {
  jobs: JobRun[];
  /** Why the load stopped early. */
  error?: string;
}

/**
 * Run one job per upload, one after another. Stops at the first job that does
 * not complete, and never sends an upload a second time.
 */
export async function runLoad(
  api: IngestApi,
  spec: JobSpec,
  uploads: AsyncIterable<Upload>,
  { pollMs = 2000, onUpdate = (_jobs: JobRun[]) => {} } = {},
): Promise<LoadResult> {
  const jobs: JobRun[] = [];
  try {
    for await (const { csv, firstRow, lastRow } of uploads) {
      let run: JobRun | undefined;
      const job = await runJob(api, spec, csv, {
        pollMs,
        onUpdate: (latest) => {
          if (!run) {
            run = { job: latest, firstRow, lastRow, submitted: false };
            jobs.push(run);
          }
          run.job = latest;
          run.submitted ||= latest.state !== "Open" && latest.state !== "Aborted";
          onUpdate([...jobs]);
        },
      });
      if (job.state !== "JobComplete") {
        return { jobs, error: `Job ${job.id} ended as ${job.state}. ${job.errorMessage ?? ""}` };
      }
    }
    return { jobs };
  } catch (error) {
    return { jobs, error: (error as Error).message };
  }
}

/** What the user needs to know when a load stops before the end of the file. */
export function unsentNotice({ jobs }: LoadResult, totalRows: number): string[] {
  const notices: string[] = [];
  const range = (from: number, to: number) => `${from.toLocaleString()}-${to.toLocaleString()}`;
  const last = jobs.at(-1);
  if (last && !last.submitted && last.job.state === "Open") {
    notices.push(
      `Rows ${range(last.firstRow, last.lastRow)}: could not confirm whether job ${last.job.id} was ` +
        "submitted. Check Setup > Bulk Data Load Jobs before sending them again.",
    );
  } else if (last?.submitted && !isFinished(last.job)) {
    notices.push(
      `Job ${last.job.id} was submitted and is still running in Salesforce. ` +
        "Follow it in Setup > Bulk Data Load Jobs.",
    );
  }

  const unconfirmed = last && !last.submitted && last.job.state === "Open";
  const sent = Math.max(0, ...jobs.filter((j) => j.submitted).map((j) => j.lastRow));
  const from = (unconfirmed ? last.lastRow : sent) + 1;
  if (from <= totalRows) notices.push(`Rows ${range(from, totalRows)} were not sent.`);
  return notices;
}
