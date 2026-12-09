import type { IngestApi, Job, Operation } from "../salesforce/ingest";

const FINISHED: Job["state"][] = ["JobComplete", "Failed", "Aborted"];

/** Create one job, upload its data and wait for Salesforce to finish it. */
export async function runJob(
  api: IngestApi,
  object: string,
  operation: Operation,
  csv: string | Blob,
  { pollMs = 2000, onUpdate = (_job: Job) => {} } = {},
): Promise<Job> {
  const created = await api.createJob(object, operation);
  try {
    await api.uploadData(created.id, csv);
    await api.completeUpload(created.id);
  } catch (error) {
    await abortIfOpen(api, created.id);
    throw error;
  }

  let job = await api.getJob(created.id);
  onUpdate(job);
  while (!FINISHED.includes(job.state)) {
    await new Promise((resolve) => setTimeout(resolve, pollMs));
    job = await api.getJob(created.id);
    onUpdate(job);
  }
  return job;
}

/**
 * Tidy up a half-uploaded job. A job that is no longer open was accepted by
 * Salesforce and is left alone. Failures here must not hide the original error.
 */
async function abortIfOpen(api: IngestApi, jobId: string): Promise<void> {
  try {
    if ((await api.getJob(jobId)).state === "Open") await api.abortJob(jobId);
  } catch {
    // The job stays visible in Salesforce under Bulk Data Load Jobs.
  }
}
