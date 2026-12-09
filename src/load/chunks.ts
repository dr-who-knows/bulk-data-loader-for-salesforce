import { readRows, toLine } from "./csv";
import type { Plan } from "./mapping";

/** Salesforce's advised size per job: 150 MB once base64 encoded. */
export const MAX_JOB_BYTES = 100_000_000;

export interface Upload {
  csv: Blob;
  /** 1-based data rows of the source file held by this upload. */
  firstRow: number;
  lastRow: number;
}

function utf8Length(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    // A surrogate pair is two units and four bytes.
    bytes += code < 0x80 ? 1 : code < 0x800 || (code >= 0xd800 && code <= 0xdfff) ? 2 : 3;
  }
  return bytes;
}

/**
 * Rewrite the source file with the mapped columns, split into uploads of at most
 * `maxBytes`. Only one upload is held in memory at a time.
 */
export async function* buildUploads(
  file: Blob,
  delimiter: string,
  columns: Plan["columns"],
  maxBytes = MAX_JOB_BYTES,
): AsyncGenerator<Upload> {
  const header = toLine(columns.map((c) => c.target));
  let blocks: Blob[] = [];
  let lines: string[] = [header];
  let buffered = 0;
  let size = utf8Length(header);
  let firstRow = 1;
  let row = 0;
  let isHeader = true;

  const take = (): Upload => {
    const csv = new Blob([...blocks, lines.join("")], { type: "text/csv" });
    return { csv, firstRow, lastRow: row };
  };

  for await (const values of readRows(file.stream(), delimiter)) {
    if (isHeader) {
      isHeader = false;
      continue;
    }
    const line = toLine(
      columns.map((c) => {
        const value = values[c.index] ?? "";
        return value === "" && c.blankClears ? "#N/A" : value;
      }),
    );
    const bytes = utf8Length(line);
    if (size + bytes > maxBytes && row >= firstRow) {
      yield take();
      blocks = [];
      lines = [header];
      buffered = 0;
      size = utf8Length(header);
      firstRow = row + 1;
    }
    row++;
    lines.push(line);
    size += bytes;
    buffered += line.length;
    // Fold finished lines into a Blob to keep the number of strings small.
    if (buffered > 1_000_000) {
      blocks.push(new Blob([lines.join("")]));
      lines = [];
      buffered = 0;
    }
  }
  if (row >= firstRow) yield take();
}
