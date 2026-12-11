import { readRows } from "./csv";

export interface FailureGroup {
  /** Salesforce's status code, such as REQUIRED_FIELD_MISSING; may be empty. */
  code: string;
  message: string;
  count: number;
  /** Some of the first failed row's values. */
  example: string;
}

export interface Failures {
  groups: FailureGroup[];
  /** Rows whose reason is not among the groups. */
  other: number;
}

const MAX_GROUPS = 50;
const EXAMPLE_CELLS = 3;
const EXAMPLE_LENGTH = 40;

/** A 15 or 18 character word with a digit in it. */
const RECORD_ID = /\b(?=[a-zA-Z]*\d)(?:[a-zA-Z0-9]{18}|[a-zA-Z0-9]{15})\b/g;

/** Salesforce writes `CODE:message:Field1, Field2 --`. */
export function describeError(error: string): { code: string; message: string } {
  const text = error.replace(/\s*--\s*$/, "");
  const parts = /^([A-Z][A-Z0-9_]+):([\s\S]*?)(?::[\w, ]*)?$/.exec(text);
  const [code, message] = parts ? [parts[1]!, parts[2]!] : ["", text];
  // Record IDs differ from row to row, which would give every row its own reason.
  return { code, message: message.replace(RECORD_ID, "…").trim() };
}

/** Failed-result files, summed up by reason, the most frequent first. */
export async function groupFailures(parts: AsyncIterable<Response>): Promise<Failures> {
  const groups = new Map<string, FailureGroup>();
  let other = 0;

  for await (const part of parts) {
    let header: string[] | undefined;
    let errorColumn = -1;
    for await (const row of readRows(part.body!, ",")) {
      if (!header) {
        header = row;
        errorColumn = header.indexOf("sf__Error");
        continue;
      }
      const { code, message } = describeError(row[errorColumn] ?? "");
      const key = `${code}\n${message}`;
      const group = groups.get(key);
      if (group) group.count++;
      else if (groups.size < MAX_GROUPS) {
        groups.set(key, { code, message, count: 1, example: exampleOf(header, row) });
      } else other++;
    }
  }

  return { groups: [...groups.values()].sort((a, b) => b.count - a.count), other };
}

function exampleOf(header: string[], row: string[]): string {
  return header
    .map((name, i) => ({ name, value: row[i] ?? "" }))
    .filter(({ name, value }) => !name.startsWith("sf__") && value !== "")
    .slice(0, EXAMPLE_CELLS)
    .map(({ name, value }) => {
      const short = value.length > EXAMPLE_LENGTH ? `${value.slice(0, EXAMPLE_LENGTH)}…` : value;
      return `${name}: ${short}`;
    })
    .join(", ");
}
