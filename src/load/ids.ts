import { readRows } from "./csv";

const RECORD_ID = /^[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?$/;

/**
 * Read every row before a delete. Returns why the column cannot be sent, or ""
 * when each row holds an ID of the chosen object.
 */
export async function checkIds(
  file: Blob,
  delimiter: string,
  column: number,
  object: { name: string; keyPrefix: string | null },
): Promise<string> {
  let row = -1; // the header
  let bad = 0;
  let first = "";
  for await (const values of readRows(file.stream(), delimiter)) {
    row++;
    if (row === 0) continue;
    const id = values[column] ?? "";
    if (RECORD_ID.test(id) && id.startsWith(object.keyPrefix ?? "")) continue;
    bad++;
    first ||= `row ${row.toLocaleString()} has ${id ? `"${id.slice(0, 40)}"` : "no value"}`;
  }
  if (!bad) return "";
  const rows = bad === 1 ? "1 row has" : `${bad.toLocaleString()} rows have`;
  return `${rows} no ${object.name} ID (${first}). Nothing is sent until every row has one.`;
}
