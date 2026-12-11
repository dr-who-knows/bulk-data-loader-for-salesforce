import type { Field } from "../salesforce/describe";
import type { Operation } from "../salesforce/ingest";

/** One entry per source column: the CSV header to send, or "" to skip the column. */
export type Mapping = string[];

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function isWritable(field: Field, operation: Operation): boolean {
  if (operation === "insert") return field.createable;
  if (operation === "update") return field.updateable;
  return field.createable || field.updateable;
}

/** Fields that can identify a record in an upsert. */
export function keyFields(fields: Field[]): Field[] {
  return fields.filter((f) => f.externalId || f.idLookup);
}

/** The field that finds the record; it is never cleared. */
function keyField(operation: Operation, externalIdField: string): string {
  if (operation === "update") return "Id";
  return operation === "upsert" ? externalIdField : "";
}

/**
 * The header Salesforce expects for what the user typed, or an error.
 * Accepts a field name, or a relationship such as `Account.External_Id__c`
 * (`Lead:Who.Email` when the lookup can point to several objects).
 */
export function resolveTarget(
  text: string,
  fields: Field[],
  operation: Operation,
  externalIdField: string,
): { target: string } | { error: string } {
  const relation = /^(?:(\w+):)?(\w+)\.(\w+)$/.exec(text);
  if (relation) {
    const [, type, name, parentField] = relation;
    const field = fields.find((f) => f.relationshipName && same(f.relationshipName, name!));
    if (!field) return { error: `No relationship called ${name}` };
    if (!isWritable(field, operation)) return { error: `${field.name} cannot be set` };
    const polymorphic = field.referenceTo.length > 1;
    const parent = field.referenceTo.find((t) => type && same(t, type));
    if (polymorphic && !parent) {
      return { error: `Write it as Type:${field.relationshipName}.${parentField}` };
    }
    if (!polymorphic && type) return { error: `Remove "${type}:"` };
    const prefix = parent ? `${parent}:` : "";
    return { target: `${prefix}${field.relationshipName}.${parentField}` };
  }

  const field = fields.find((f) => same(f.name, text));
  if (!field) return { error: "No such field" };
  const key = keyField(operation, externalIdField);
  if (!same(field.name, key) && !isWritable(field, operation)) {
    return { error: `${field.name} cannot be set by ${operation}` };
  }
  return { target: field.name };
}

/** Match each column by API name, then label. Unmatched columns are skipped. */
export function autoMap(
  header: string[],
  fields: Field[],
  operation: Operation,
  externalIdField: string,
): Mapping {
  const used = new Set<string>();
  return header.map((column) => {
    const name = column.trim();
    const field =
      fields.find((f) => same(f.name, name)) ?? fields.find((f) => same(f.label, name));
    const resolved = resolveTarget(field?.name ?? name, fields, operation, externalIdField);
    if (!("target" in resolved) || used.has(resolved.target)) return "";
    used.add(resolved.target);
    return resolved.target;
  });
}

const words = (text: string): string[] =>
  text
    .replace(/__c$/i, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .match(/[a-z0-9]+/g) ?? [];

/**
 * A likely field for a column that did not match, such as Billing Street for
 * "Street". It is offered to the user and never applied by itself.
 */
export function suggestField(
  column: string,
  fields: Field[],
  operation: Operation,
  externalIdField: string,
  used: Mapping,
): Field | undefined {
  const wanted = words(column);
  if (!wanted.length) return;
  let best: Field | undefined;
  let bestScore = 0;

  for (const field of fields) {
    if (used.some((target) => same(target.trim(), field.name))) continue;
    if ("error" in resolveTarget(field.name, fields, operation, externalIdField)) continue;
    for (const text of [field.label, field.name]) {
      const has = words(text);
      // The same words, however written, beat a field that merely includes them.
      let score = wanted.every((w) => has.includes(w)) ? wanted.length / has.length : 0;
      if (wanted.join("") === has.join("")) score = 2;
      if (score > bestScore) [best, bestScore] = [field, score];
    }
  }
  return best;
}

export interface Plan {
  /** Source columns to send, in order, with their CSV headers. */
  columns: { index: number; target: string; blankClears: boolean }[];
  /** Why the load cannot start; empty when it can. */
  problems: string[];
}

/** The column a delete takes its IDs from unless the user picks another; -1 if none. */
export const findIdColumn = (header: string[]) =>
  header.findIndex((column) => same(column.trim(), "Id"));

/** A delete sends the ID column and nothing else. */
export function planDelete(idColumn: number): Plan {
  return idColumn < 0
    ? { columns: [], problems: ["Choose the column with the record IDs."] }
    : { columns: [{ index: idColumn, target: "Id", blankClears: false }], problems: [] };
}

export function planColumns(
  mapping: Mapping,
  fields: Field[],
  operation: Operation,
  externalIdField: string,
  blankClears: boolean,
): Plan {
  const problems: string[] = [];
  const columns: Plan["columns"] = [];
  const key = keyField(operation, externalIdField);

  mapping.forEach((text, index) => {
    if (!text.trim()) return;
    const resolved = resolveTarget(text.trim(), fields, operation, externalIdField);
    if ("error" in resolved) {
      problems.push(`${text}: ${resolved.error}.`);
    } else if (columns.some((c) => same(c.target, resolved.target))) {
      problems.push(`${resolved.target} is mapped twice.`);
    } else {
      const { target } = resolved;
      const clears = blankClears && operation !== "insert" && !same(target, key);
      columns.push({ index, target, blankClears: clears });
    }
  });

  if (!columns.length) problems.push("Map at least one column.");
  if (operation === "upsert" && !externalIdField) problems.push("Choose the external ID field.");
  else if (key && !columns.some((c) => same(c.target, key))) {
    problems.push(`Map a column to ${key}.`);
  }
  return { columns, problems };
}
