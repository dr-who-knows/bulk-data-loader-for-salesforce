/*
 * Result files of Bulk API 1.0 jobs, written like those of 2.0.
 *
 * For a load, 1.0 keeps what was uploaded and what became of it in separate files
 * for each batch. Results come in the order of the uploaded rows, so the two are
 * joined row by row. Each generator yields CSV pieces that all start with the header.
 */
import { CsvError, readRows, toLine } from "../load/csv";
import type { BulkV1Api, BulkV1Batch } from "../salesforce/bulkV1";
import type { ResultKind } from "../salesforce/ingest";

/** Records of an export held in memory at a time. */
const PART_ROWS = 10_000;

/** What 1.0 sends instead of a CSV file when a query matches nothing. */
const NO_RECORDS = "Records not found for this query";

/** The rows of a downloaded CSV file; 1.0 always separates with commas. */
async function* rowsOf(response: Response): AsyncGenerator<string[]> {
  try {
    yield* readRows(response.body!, ",");
  } catch (error) {
    if (error instanceof CsvError) throw error;
    throw new Error("The download was interrupted. Save the file again.");
  }
}

/** A failed batch may still have processed some of its rows. */
const hasResults = ({ state, numberRecordsProcessed }: BulkV1Batch) =>
  state === "Completed" || (state === "Failed" && numberRecordsProcessed > 0);

const RESULT_COLUMNS = ["Id", "Success", "Created", "Error"];

/** What became of one uploaded row, as Salesforce wrote it. */
interface Outcome {
  id: string;
  success: string;
  created: string;
  error: string;
}

async function readOutcomes(api: BulkV1Api, jobId: string, batch: BulkV1Batch): Promise<Outcome[]> {
  if (!hasResults(batch)) return [];
  const rows: string[][] = [];
  for await (const row of rowsOf(await api.batchResult(jobId, batch.id))) rows.push(row);
  const [header = [], ...outcomes] = rows;
  const [id, success, created, error] = RESULT_COLUMNS.map((name) => {
    const at = header.indexOf(name);
    if (at < 0) throw new Error(`The results of batch ${batch.id} have no ${name} column.`);
    return at;
  });
  return outcomes.map((row) => ({
    id: row[id!]!,
    success: row[success!]!,
    created: row[created!]!,
    error: row[error!]!,
  }));
}

/** The files a load can be saved as. "uploaded" and "results" are the two left unjoined. */
export type LoadFile = ResultKind | "uploaded" | "results";

interface Layout {
  header: (uploaded: string[]) => string[];
  /** The line for an uploaded row, if it belongs in this file. */
  line: (row: string[], outcome?: Outcome) => string[] | undefined;
}

const succeeded = (outcome?: Outcome) => outcome?.success === "true";

const LAYOUTS: Record<LoadFile, Layout> = {
  successfulResults: {
    header: (uploaded) => ["sf__Id", "sf__Created", ...uploaded],
    line: (row, o) => (succeeded(o) ? [o!.id, o!.created, ...row] : undefined),
  },
  failedResults: {
    header: (uploaded) => ["sf__Id", "sf__Error", ...uploaded],
    line: (row, o) => (o && !succeeded(o) ? [o.id, o.error, ...row] : undefined),
  },
  unprocessedrecords: {
    header: (uploaded) => uploaded,
    line: (row, o) => (o ? undefined : row),
  },
  uploaded: { header: (uploaded) => uploaded, line: (row) => row },
  // A blank line for a row without a result keeps line n about line n of "uploaded".
  results: {
    header: () => RESULT_COLUMNS,
    line: (_row, o) => (o ? [o.id, o.success, o.created, o.error] : ["", "", "", ""]),
  },
};

/** One file of a load, one piece per batch. */
export async function* bulkV1LoadFile(
  api: BulkV1Api,
  jobId: string,
  file: LoadFile,
): AsyncGenerator<Response> {
  const layout = LAYOUTS[file];
  let first: string | undefined;

  for (const batch of await api.listBatches(jobId)) {
    const outcomes = await readOutcomes(api, jobId, batch);
    let header: string | undefined;
    let csv = "";
    let rows = 0;
    for await (const row of rowsOf(await api.batchRequest(jobId, batch.id))) {
      if (header === undefined) {
        header = toLine(layout.header(row));
        csv = header;
        continue;
      }
      const line = layout.line(row, outcomes[rows++]);
      if (line) csv += toLine(line);
    }
    // Rows are matched by position, so a count that is off would pair the wrong ones.
    if (outcomes.length > rows || (batch.state === "Completed" && outcomes.length < rows)) {
      throw new Error(
        `Batch ${batch.id} has ${rows} uploaded rows but ${outcomes.length} results, ` +
          "so they cannot be matched.",
      );
    }
    if (header === undefined) continue;
    first ??= header;
    // Only the first header is kept, so every batch must have the same columns.
    if (header !== first) {
      throw new Error("The batches of this job have different columns, so they do not fit one file.");
    }
    yield new Response(csv);
  }
}

/** The records of an export, from every result file of every finished batch. */
export async function* bulkV1ExportResults(
  api: BulkV1Api,
  jobId: string,
  onRecords: (count: number) => void,
): AsyncGenerator<Response> {
  for (const batch of await api.listBatches(jobId)) {
    // With PK chunking the batch holding the query itself is not processed.
    if (batch.state !== "Completed") continue;
    for (const resultId of await api.resultIds(jobId, batch.id)) {
      let header: string | undefined;
      let csv = "";
      let count = 0;
      for await (const row of rowsOf(await api.queryResult(jobId, batch.id, resultId))) {
        if (header === undefined) {
          if (row.length === 1 && row[0] === NO_RECORDS) break;
          header = toLine(row);
          csv = header;
          continue;
        }
        csv += toLine(row);
        if (++count < PART_ROWS) continue;
        onRecords(count);
        yield new Response(csv);
        csv = header;
        count = 0;
      }
      if (header === undefined) continue;
      onRecords(count);
      yield new Response(csv);
    }
  }
}
