import { useEffect, useState } from "react";
import type { IngestApi, Operation, ResultKind } from "../salesforce/ingest";
import { isFinished } from "../salesforce/poll";
import { downloadCsv } from "../ui/saveCsv";
import { Spinner } from "../ui/Spinner";
import { type Failures, groupFailures } from "./failures";
import { isDeletion, OPERATIONS, plural } from "./operations";
import { type JobRun, type LoadResult, unsentNotice } from "./run";

interface Props {
  api: IngestApi;
  operation: Operation;
  object: string;
  fileName: string;
  jobs: JobRun[];
  totalRows: number;
  /** Set once the load has ended. */
  result?: LoadResult & { seconds: number };
  /** Another file with the same operation and object. */
  onAgain: () => void;
  onStartOver: () => void;
}

export function RunPanel(props: Props) {
  const { api, operation, object, jobs, totalRows, result } = props;
  const [error, setError] = useState("");
  const [downloaded, setDownloaded] = useState("");
  const [downloading, setDownloading] = useState(false);
  const { label, done: verb } = OPERATIONS[operation];

  const done = jobs.filter((j) => j.submitted && isFinished(j.job));
  const sum = (count: (j: JobRun) => number | undefined) =>
    jobs.reduce((total, j) => total + (count(j) ?? 0), 0);
  const processed = sum((j) => j.job.numberRecordsProcessed);
  const failed = sum((j) => j.job.numberRecordsFailed);
  const succeeded = processed - failed;
  const interrupted = done.filter((j) => j.job.state !== "JobComplete");
  const share = (rows: number) => `${(100 * rows) / totalRows}%`;

  async function download(kind: ResultKind, suffix: string, from: JobRun[]) {
    setError("");
    setDownloaded("");
    setDownloading(true);
    try {
      const file = `${object}-${operation}-${suffix}.csv`;
      await downloadCsv(file, results(kind, from));
      setDownloaded(`Downloaded ${file}`);
    } catch (e) {
      setError((e as Error).message);
    }
    setDownloading(false);
  }

  async function* results(kind: ResultKind, from: JobRun[]) {
    for (const j of from) yield api.getResults(j.job.id, kind);
  }

  return (
    <>
      <div className="card row spread">
        <span>
          {label} {isDeletion(operation) ? "in" : "into"} <strong>{object}</strong> from{" "}
          <strong>{props.fileName}</strong>
        </span>
        {result && (
          <div className="row">
            <button onClick={props.onAgain}>Load another file into {object}</button>
            <button className="link" onClick={props.onStartOver}>
              Start over
            </button>
          </div>
        )}
      </div>

      <div className="card">
        <p role="status">
          <span className="big">
            {succeeded.toLocaleString()} {verb}, {failed.toLocaleString()} failed
          </span>{" "}
          <span className="muted">
            of {plural(totalRows, "row")}
            {result && `, in ${result.seconds ? plural(result.seconds, "second") : "under a second"}`}
          </span>
        </p>
        <div className="bar">
          <i style={{ width: share(succeeded) }} />
          <b style={{ width: share(failed) }} />
        </div>
        {!result && (
          <p className="warning">
            <Spinner />
            Running. Keep this tab open until all {plural(totalRows, "row")} are sent.
          </p>
        )}
        {result?.error && <p className="error">{result.error}</p>}
        {result &&
          unsentNotice(result, totalRows).map((notice) => (
            <p key={notice} className="warning">
              {notice}
            </p>
          ))}
        {result && (
          <div className="row">
            {failed > 0 && (
              <button
                className="primary"
                disabled={downloading}
                onClick={() => download("failedResults", "failed", done)}
              >
                Download {plural(failed, "failed row")}
              </button>
            )}
            {succeeded > 0 && (
              <button
                disabled={downloading}
                onClick={() => download("successfulResults", "successful", done)}
              >
                Download {plural(succeeded, "successful row")}
              </button>
            )}
            {interrupted.length > 0 && (
              <button
                disabled={downloading}
                onClick={() => download("unprocessedrecords", "unprocessed", interrupted)}
              >
                Download unprocessed rows
              </button>
            )}
          </div>
        )}
        {downloading && (
          <p>
            <Spinner />
            Downloading…
          </p>
        )}
        {downloaded && <p>{downloaded}</p>}
        {error && <p className="error">{error}</p>}
      </div>

      {result && <FailureReasons api={api} jobs={result.jobs} />}

      {jobs.length > 0 && (
        <details className="card">
          <summary>{plural(jobs.length, "Salesforce job")}</summary>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Rows</th>
                  <th>Job</th>
                  <th>State</th>
                  <th className="num">Processed</th>
                  <th className="num">Failed</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map(({ job, firstRow, lastRow }) => (
                  <tr key={job.id}>
                    <td>
                      {firstRow.toLocaleString()}-{lastRow.toLocaleString()}
                    </td>
                    <td className="mono">{job.id}</td>
                    <td>{job.state}</td>
                    <td className="num">{job.numberRecordsProcessed?.toLocaleString()}</td>
                    <td className="num">{job.numberRecordsFailed?.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </>
  );
}

/** Why rows failed, summed up from the result files of all jobs. */
function FailureReasons({ api, jobs }: { api: IngestApi; jobs: JobRun[] }) {
  const [failures, setFailures] = useState<Failures>();
  const [error, setError] = useState("");
  const failing = jobs.filter((j) => j.submitted && j.job.numberRecordsFailed);

  useEffect(() => {
    if (!failing.length) return;
    let current = true;
    async function* parts() {
      for (const j of failing) yield api.getResults(j.job.id, "failedResults");
    }
    groupFailures(parts()).then(
      (found) => current && setFailures(found),
      (e: Error) => current && setError(e.message),
    );
    return () => {
      current = false;
    };
    // The jobs of an ended load no longer change.
  }, [api, jobs]);

  if (!failing.length) return null;
  return (
    <div className="card">
      <h2>Why rows failed</h2>
      {error && <p className="error">{error}</p>}
      {!failures && !error && (
        <p className="muted">
          <Spinner />
          Reading the failed rows…
        </p>
      )}
      {failures && (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Reason</th>
                <th className="num">Rows</th>
                <th>First one</th>
              </tr>
            </thead>
            <tbody>
              {failures.groups.map((group) => (
                <tr key={`${group.code} ${group.message}`}>
                  <td>
                    {group.message}
                    {group.code && <div className="muted mono code">{group.code}</div>}
                  </td>
                  <td className="num">{group.count.toLocaleString()}</td>
                  <td className="muted">{group.example}</td>
                </tr>
              ))}
              {failures.other > 0 && (
                <tr>
                  <td>Other reasons</td>
                  <td className="num">{failures.other.toLocaleString()}</td>
                  <td />
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
