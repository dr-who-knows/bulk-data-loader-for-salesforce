/** Ingest and query jobs go through the same states. */
export type JobState =
  | "Open"
  | "UploadComplete"
  | "InProgress"
  | "JobComplete"
  | "Failed"
  | "Aborted"
  /** Bulk API 1.0 only: takes no more data, though it may still be processing. */
  | "Closed";

const FINISHED: JobState[] = ["JobComplete", "Failed", "Aborted"];
const MAX_POLL_MS = 10_000;

export const isFinished = (job: { state: JobState }) => FINISHED.includes(job.state);

/** Poll, less and less often, until Salesforce is done with a job. */
export async function waitForJob<Job extends { state: JobState }>(
  getJob: () => Promise<Job>,
  { pollMs = 2000, onUpdate = (_job: Job) => {} } = {},
): Promise<Job> {
  let delay = pollMs;
  for (;;) {
    const job = await getJob();
    onUpdate(job);
    if (isFinished(job)) return job;
    await new Promise((resolve) => setTimeout(resolve, delay));
    delay = Math.min(delay * 1.5, MAX_POLL_MS);
  }
}
