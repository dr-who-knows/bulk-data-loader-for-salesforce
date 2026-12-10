import { useEffect, useState } from "react";
import type { IngestApi, ResultKind } from "../salesforce/ingest";
import { isFinished } from "../salesforce/poll";
import { pickCsvFile, writeCsvParts } from "../ui/saveCsv";
import { readRows } from "./csv";
import { type JobRun, type LoadResult, unsentNotice } from "./run";

const PREVIEW_ROWS = 20;

interface Props {
  api: IngestApi;
  /** Prefix for suggested file names. */
  name: string;
  jobs: JobRun[];
  totalRows: number;
  /** Set once the load has ended. */
  result?: LoadResult;
  onNewLoad: () => void;
}

export function RunPanel({ api, name, jobs, totalRows, result, onNewLoad }: Props) {
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [saving, setSaving] = useState(false);

  const done = jobs.filter((j) => j.submitted && isFinished(j.job));
  const sum = (count: (j: JobRun) => number | undefined) =>
    jobs.reduce((total, j) => total + (count(j) ?? 0), 0);
  const processed = sum((j) => j.job.numberRecordsProcessed);
  const failed = sum((j) => j.job.numberRecordsFailed);
  const interrupted = done.filter((j) => j.job.state !== "JobComplete");

  async function* results(kind: ResultKind, from: JobRun[]) {
    for (const j of from) yield api.getResults(j.job.id, kind);
  }

  async function save(kind: ResultKind, label: string, from: JobRun[]) {
    setError("");
    setSaved("");
    try {
      const handle = await pickCsvFile(`${name}-${label}.csv`);
      setSaving(true);
      await writeCsvParts(await handle.createWritable(), results(kind, from));
      setSaved(`Saved ${handle.name}`);
    } catch (e) {
      // Closing the file picker is not an error.
      if ((e as Error).name !== "AbortError") setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section>
      <h2>{result ? "Result" : "Running"}</h2>
      {!result && (
        <p className="warning">Keep this tab open until all {totalRows.toLocaleString()} rows are sent.</p>
      )}
      <p>
        <strong>
          {(processed - failed).toLocaleString()} succeeded, {failed.toLocaleString()} failed
        </strong>{" "}
        of {totalRows.toLocaleString()} rows
      </p>
      {jobs.length > 0 && (
        <table>
          <thead>
            <tr>
              <th>Rows</th>
              <th>Job</th>
              <th>State</th>
              <th>Processed</th>
              <th>Failed</th>
            </tr>
          </thead>
          <tbody>
            {jobs.map(({ job, firstRow, lastRow }) => (
              <tr key={job.id}>
                <td>
                  {firstRow.toLocaleString()}-{lastRow.toLocaleString()}
                </td>
                <td>{job.id}</td>
                <td>{job.state}</td>
                <td>{job.numberRecordsProcessed?.toLocaleString()}</td>
                <td>{job.numberRecordsFailed?.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {result?.error && <p className="error">{result.error}</p>}
      {result &&
        unsentNotice(result, totalRows).map((notice) => (
          <p key={notice} className="warning">
            {notice}
          </p>
        ))}

      {result && (
        <>
          <p className="actions">
            {processed - failed > 0 && (
              <button disabled={saving} onClick={() => save("successfulResults", "successful", done)}>
                Save successful rows
              </button>
            )}
            {failed > 0 && (
              <button disabled={saving} onClick={() => save("failedResults", "failed", done)}>
                Save failed rows
              </button>
            )}
            {interrupted.length > 0 && (
              <button
                disabled={saving}
                onClick={() => save("unprocessedrecords", "unprocessed", interrupted)}
              >
                Save unprocessed rows
              </button>
            )}
            <button className="secondary" onClick={onNewLoad}>
              New load
            </button>
          </p>
          {saving && <p>Saving…</p>}
          {saved && <p>{saved}</p>}
          {error && <p className="error">{error}</p>}
          <FailedPreview api={api} job={done.find((j) => j.job.numberRecordsFailed)?.job.id} />
        </>
      )}
    </section>
  );
}

/** The first failed rows, from the first job that has any. */
function FailedPreview({ api, job }: { api: IngestApi; job?: string }) {
  const [rows, setRows] = useState<string[][]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!job) return;
    (async () => {
      const response = await api.getResults(job, "failedResults");
      const preview: string[][] = [];
      for await (const row of readRows(response.body!, ",")) {
        preview.push(row);
        if (preview.length > PREVIEW_ROWS) break;
      }
      setRows(preview);
    })().catch((e: Error) => setError(e.message));
  }, [api, job]);

  if (error) return <p className="error">{error}</p>;
  const [header, ...body] = rows;
  if (!header) return null;
  return (
    <>
      <h3>First failed rows</h3>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {header.map((name, i) => (
                <th key={i}>{name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {body.map((row, i) => (
              <tr key={i}>
                {row.map((value, j) => (
                  <td key={j}>{value}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
