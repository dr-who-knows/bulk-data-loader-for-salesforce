import { toLine } from "../load/csv";
import { waitForJob } from "../salesforce/poll";
import type { QueryApi, QueryJob, RestQueryApi } from "../salesforce/query";
import type { ChildRows } from "../settings/preferences";
import { fillChildren, headers, type Shape, shapeOf, toRows } from "./rows";
import { selectList } from "./soql";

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

/**
 * Every batch of a Query API result as CSV, each with the header, as the pages
 * of a Bulk query have. Records are fetched as they are asked for.
 */
export async function* queryPages(
  api: RestQueryApi,
  query: string,
  includeDeleted: boolean,
  childRows: ChildRows,
  { onTotal = (_total: number) => {}, onRecords = (_count: number) => {} } = {},
): AsyncGenerator<Response> {
  let batch = await api.first(query, includeDeleted);
  onTotal(batch.totalSize);
  let shape: Shape | undefined;
  for (;;) {
    shape ??= shapeOf(selectList(query), batch.records);
    let csv = toLine(headers(shape, childRows));
    for (const record of batch.records) {
      await fillChildren(record, shape, api.more);
      for (const row of toRows(record, shape, childRows)) csv += toLine(row);
    }
    onRecords(batch.records.length);
    yield new Response(csv);
    if (batch.done) return;
    batch = await api.more(batch.nextRecordsUrl!);
  }
}

/** Why a saved export should not be trusted, or "" if its count is right. */
export function countMismatch(expected: number | undefined, saved: number): string {
  if (expected === undefined || expected === saved) return "";
  return (
    `Salesforce counted ${expected.toLocaleString()} records but returned ` +
    `${saved.toLocaleString()}. Check the file before relying on it.`
  );
}
