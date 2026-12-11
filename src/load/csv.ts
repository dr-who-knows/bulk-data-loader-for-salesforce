/*
 * Streaming CSV reader and writer.
 *
 * Papa Parse is not used: it decodes a file in separate slices, which corrupts
 * characters that straddle two slices.
 */

export class CsvError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CsvError";
  }
}

/** Salesforce allows 131,072 characters, so a longer field means broken quoting. */
const MAX_FIELD = 1_000_000;

const NOT_UTF8 = "This file is not UTF-8. In Excel, save it as 'CSV UTF-8' and pick it again.";

/**
 * Rows of a UTF-8 CSV stream, including the header. Blank lines are skipped.
 * Anything ambiguous is refused rather than guessed.
 */
export async function* readRows(
  stream: ReadableStream<Uint8Array>,
  delimiter: string,
): AsyncGenerator<string[]> {
  const parser = new Parser(delimiter);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const reader = stream.getReader();
  const decode = (bytes?: Uint8Array) => {
    try {
      return decoder.decode(bytes, { stream: bytes !== undefined });
    } catch {
      throw new CsvError(NOT_UTF8);
    }
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      yield* parser.push(decode(done ? undefined : value));
      if (done) break;
    }
    yield* parser.end();
  } finally {
    void reader.cancel();
  }
}

class Parser {
  private field = "";
  private row: string[] = [];
  private rows: string[][] = [];
  private line = 1;
  /** plain: unquoted text. closed: just after a quote inside a quoted field. */
  private state: "start" | "plain" | "quoted" | "closed" | "closedCr" = "start";

  constructor(private readonly delimiter: string) {}

  push(text: string): string[][] {
    for (let i = 0; i < text.length; i++) this.read(text[i]!);
    return this.rows.splice(0);
  }

  end(): string[][] {
    if (this.state === "quoted") {
      throw new CsvError(`A quoted value is never closed (starts before line ${this.line}).`);
    }
    if (this.state !== "start" || this.row.length) this.endRow();
    return this.rows.splice(0);
  }

  private read(char: string): void {
    if (char === "\n") this.line++;
    switch (this.state) {
      case "quoted":
        if (char === '"') this.state = "closed";
        else this.append(char);
        return;
      case "closed":
        if (char === '"') {
          this.append('"');
          this.state = "quoted";
        } else if (char === "\r") this.state = "closedCr";
        else if (char === this.delimiter) this.endField();
        else if (char === "\n") this.endRow();
        else this.fail("Unexpected text after a closing quote");
        return;
      case "closedCr":
        if (char === "\n") this.endRow();
        else this.fail("Unexpected text after a closing quote");
        return;
      default:
        if (char === this.delimiter) this.endField();
        else if (char === "\n") {
          if (this.field.endsWith("\r")) this.field = this.field.slice(0, -1);
          const blank = !this.row.length && !this.field;
          if (blank) this.state = "start";
          else this.endRow();
        } else if (char === '"' && this.state === "start") this.state = "quoted";
        else {
          this.append(char);
          this.state = "plain";
        }
    }
  }

  private append(char: string): void {
    if (this.field.length >= MAX_FIELD) this.fail("A value is too long; check for a stray quote");
    this.field += char;
  }

  private endField(): void {
    this.row.push(this.field);
    this.field = "";
    this.state = "start";
  }

  private endRow(): void {
    this.endField();
    this.rows.push(this.row);
    this.row = [];
  }

  private fail(reason: string): never {
    throw new CsvError(`${reason} (line ${this.line}).`);
  }
}

/** The most frequent candidate outside quotes on the header line. */
export function detectDelimiter(head: string): string {
  const counts = new Map([",", ";", "\t", "|"].map((d) => [d, 0]));
  let quoted = false;
  for (const char of head) {
    if (char === '"') quoted = !quoted;
    else if (!quoted && char === "\n") break;
    else if (!quoted && counts.has(char)) counts.set(char, counts.get(char)! + 1);
  }
  return [...counts].reduce((best, next) => (next[1] > best[1] ? next : best))[0];
}

/** One comma-separated line ending in LF, as the Bulk API job is declared. */
export function toLine(values: string[]): string {
  const line = values
    .map((v) => (/[",\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v))
    .join(",");
  // A lone empty value must not become a blank line, which would drop the row.
  return `${line || '""'}\n`;
}

export interface FileSummary {
  delimiter: string;
  header: string[];
  /** The first two data rows, shown next to the mapping. */
  sample: string[][];
  rows: number;
  /** Per column, how many cells hold #N/A. */
  naCounts: number[];
}

/** Read the whole file once, so that problems surface before anything is sent. */
export async function inspectCsv(
  file: Blob,
  onProgress: (rows: number) => void = () => {},
): Promise<FileSummary> {
  const delimiter = detectDelimiter(await file.slice(0, 65_536).text());
  let header: string[] | undefined;
  const sample: string[][] = [];
  let naCounts: number[] = [];
  let rows = 0;

  for await (const row of readRows(file.stream(), delimiter)) {
    if (!header) {
      if (row.some((name) => name.includes("\r"))) {
        throw new CsvError("Unsupported line endings. Save the file with Windows or Unix endings.");
      }
      header = row;
      naCounts = header.map(() => 0);
      continue;
    }
    rows++;
    if (row.length !== header.length) {
      throw new CsvError(
        `Data row ${rows} has ${row.length} values, but the header has ${header.length}.`,
      );
    }
    if (rows <= 2) sample.push(row);
    row.forEach((value, i) => {
      if (value === "#N/A") naCounts[i]!++;
    });
    if (rows % 10_000 === 0) onProgress(rows);
  }

  if (!header) throw new CsvError("The file is empty.");
  return { delimiter, header, sample, rows, naCounts };
}
