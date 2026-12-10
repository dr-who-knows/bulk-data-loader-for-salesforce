import { waitForJob } from "../salesforce/poll";
import type { QueryApi, QueryJob } from "../salesforce/query";

/** Create a query job and wait for Salesforce to finish it. */
export async function runQuery(
  api: QueryApi,
  query: string,
  includeDeleted: boolean,
  { pollMs = 2000, onUpdate = (_job: QueryJob) => {} } = {},
): Promise<QueryJob> {
  const created = await api.createJob(query, includeDeleted);
  onUpdate(created);
  return waitForJob(() => api.getJob(created.id), { pollMs, onUpdate });
}

/** Every page of a finished query, fetched one at a time as it is asked for. */
export async function* resultPages(
  api: QueryApi,
  jobId: string,
  onRecords: (count: number) => void,
): AsyncGenerator<Response> {
  let locator = "";
  do {
    const response = await api.getResults(jobId, locator);
    const next = response.headers.get("Sforce-Locator");
    // Without it there is no telling whether the file would be complete.
    if (!next) throw new Error("Salesforce did not say whether more results follow.");
    onRecords(Number(response.headers.get("Sforce-NumberOfRecords")));
    yield response;
    locator = next;
  } while (locator !== "null");
}

/** Why a saved export should not be trusted, or "" if its count is right. */
export function countMismatch(expected: number | undefined, saved: number): string {
  if (expected === undefined || expected === saved) return "";
  return (
    `Salesforce counted ${expected.toLocaleString()} records but returned ` +
    `${saved.toLocaleString()}. Check the file before relying on it.`
  );
}
