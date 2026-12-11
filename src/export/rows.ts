/* Turning Query API records into CSV rows. */
import type { Batch, QueryRecord } from "../salesforce/query";
import type { ChildRows } from "../settings/preferences";
import type { Item } from "./soql";

interface Column {
  header: string;
  path: string[];
}
interface Child {
  header: string;
  /** The columns of each child record. */
  shape: Shape;
}
export type Shape = (Column | Child)[];

type Related = Batch | null | undefined;

const isObject = (value: unknown): value is QueryRecord =>
  typeof value === "object" && value !== null && !JSON.isRawJSON(value);

/** Salesforce spells keys its own way, however the query was typed. */
function keyOf(record: QueryRecord, name: string): string | undefined {
  if (name in record) return name;
  const wanted = name.toLowerCase();
  return Object.keys(record).find((key) => key.toLowerCase() === wanted);
}

function read(record: unknown, path: string[]): unknown {
  for (const name of path) {
    if (!isObject(record)) return null;
    const key = keyOf(record, name);
    record = key === undefined ? null : record[key];
  }
  return record;
}

const childrenOf = (record: QueryRecord, name: string): QueryRecord[] =>
  (read(record, [name]) as Related)?.records ?? [];

/** The path as the records spell it; unchanged where no record says. */
function spelled(records: QueryRecord[], path: string[]): string[] {
  let level = records;
  const result = path.map((name) => {
    const found = level.find((record) => keyOf(record, name) !== undefined);
    const key = found ? keyOf(found, name)! : name;
    level = level.map((record) => record[key]).filter(isObject);
    return key;
  });
  // Totals return `Account.Name` as just `Name`.
  const flat = path.length > 1 && records.every((r) => keyOf(r, path[0]!) === undefined);
  return flat && records.length ? spelled(records, path.slice(-1)) : result;
}

/** The columns of a query, spelled after the records seen so far. */
export function shapeOf(items: Item[], records: QueryRecord[]): Shape {
  const column = (path: string[]): Column => ({ header: path.join("."), path });
  return items.flatMap((item): Shape => {
    if (item.kind === "field") return [column(spelled(records, item.path))];
    if (item.kind === "named") return [column(spelled(records, [item.key]))];
    if (item.kind === "child") {
      const [name] = spelled(records, [item.relationship]);
      const children = records.flatMap((record) => childrenOf(record, name!));
      return [{ header: name!, shape: shapeOf(item.items, children) }];
    }
    if (item.kind === "all") {
      const [first] = records;
      return Object.entries(first ?? {})
        .filter(([key, value]) => key !== "attributes" && !(isObject(value) && "records" in value))
        .filter(([, value]) => !(isObject(value) && "attributes" in value))
        .map(([key]) => column([key]));
    }
    return [];
  });
}

export function headers(shape: Shape, childRows: ChildRows, prefix = ""): string[] {
  return shape.flatMap((part) =>
    "shape" in part && childRows === "row-per-child"
      ? headers(part.shape, childRows, `${prefix}${part.header}.`)
      : [prefix + part.header],
  );
}

function cell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (JSON.isRawJSON(value)) return value.rawJSON;
  // Compound fields such as an address arrive as objects.
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

function asObject(record: QueryRecord, shape: Shape): object {
  return Object.fromEntries(
    shape.map((part) => [
      part.header,
      "path" in part
        ? read(record, part.path)
        : childrenOf(record, part.header).map((child) => asObject(child, part.shape)),
    ]),
  );
}

/** The CSV rows one record becomes. */
export function toRows(record: QueryRecord, shape: Shape, childRows: ChildRows): string[][] {
  if (childRows === "row-per-parent") {
    return [
      shape.map((part) => {
        if ("path" in part) return cell(read(record, part.path));
        const children = childrenOf(record, part.header);
        return children.length
          ? JSON.stringify(children.map((child) => asObject(child, part.shape)))
          : "";
      }),
    ];
  }

  // One row per child. Two subqueries add rows one after the other, never as combinations.
  const own = shape.map((part) => ("path" in part ? [cell(read(record, part.path))] : []));
  const empty = shape.map((part, i) =>
    "path" in part ? own[i]! : headers(part.shape, childRows).map(() => ""),
  );
  const rows = shape.flatMap((part, i) =>
    "path" in part
      ? []
      : childrenOf(record, part.header).flatMap((child) =>
          toRows(child, part.shape, childRows).map((values) => empty.with(i, values).flat()),
        ),
  );
  return rows.length ? rows : [empty.flat()];
}

/** Whether Salesforce held back some of a record's child records. */
export function hasMoreChildren(record: QueryRecord, shape: Shape): boolean {
  return shape.some((part) => {
    if ("path" in part) return false;
    const related = read(record, [part.header]) as Related;
    return (
      !!related &&
      (!related.done || related.records.some((child) => hasMoreChildren(child, part.shape)))
    );
  });
}

/** Salesforce sends child records in batches too: read the rest of them. */
export async function fillChildren(
  record: QueryRecord,
  shape: Shape,
  more: (url: string) => Promise<Batch>,
): Promise<void> {
  for (const part of shape) {
    if ("path" in part) continue;
    const related = read(record, [part.header]) as Related;
    if (!related) continue;
    while (!related.done) {
      const next = await more(related.nextRecordsUrl!);
      related.records.push(...next.records);
      related.done = next.done;
      related.nextRecordsUrl = next.nextRecordsUrl;
    }
    for (const child of related.records) await fillChildren(child, part.shape, more);
  }
}
