import { type Connection, request } from "./http";
import type { JobState } from "./poll";

/** A job as Salesforce describes it. Lists omit the record counts. */
export interface JobInfo {
  id: string;
  object: string;
  operation: string;
  /** "V2Ingest" or "V2Query" for Bulk API 2.0, "Classic" for 1.0, among others. */
  jobType: string;
  state: JobState;
  createdDate: string;
  createdById: string;
  apiVersion: number;
  /** The format of the job's files, "CSV" for every 2.0 job. */
  contentType?: string;
  numberRecordsProcessed?: number;
  numberRecordsFailed?: number;
}

/** Every page of a job list. Salesforce returns jobs in no particular order. */
export async function listJobs(connection: Connection, path: string): Promise<JobInfo[]> {
  const jobs: JobInfo[] = [];
  let next: string | undefined = path;
  while (next) {
    const response: Response = await request(connection, next);
    const { done, records, nextRecordsUrl } = await response.json();
    jobs.push(...records);
    next = done ? undefined : nextRecordsUrl;
  }
  return jobs;
}
