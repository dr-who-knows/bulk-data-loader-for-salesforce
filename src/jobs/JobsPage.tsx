import { type ReactNode, useEffect, useMemo, useState } from "react";
import { countMismatch } from "../export/run";
import { plural } from "../load/operations";
import type { Connection } from "../salesforce/http";
import type { ResultKind } from "../salesforce/ingest";
import { isFinished } from "../salesforce/poll";
import { JOB_COLUMNS, type JobColumn } from "../settings/preferences";
import { downloadCsv } from "../ui/saveCsv";
import { Spinner } from "../ui/Spinner";
import { useLeaveWarning } from "../ui/useLeaveWarning";
import { bulkVersion } from "./bulk";
import { DatePicker } from "./DatePicker";
import type { DayRange } from "./days";
import { filterJobs, formatWhen, type HistoryJob, jobHistory, jobTitle, STATUS } from "./history";

const PAGE = 25;
const KINDS = [
  [undefined, "All"],
  ["load", "Loads"],
  ["export", "Exports"],
] as const;

/** What each optional column shows, and how its header and cells are styled. */
const COLUMNS: Record<
  JobColumn,
  { className?: string; cell: (job: HistoryJob, names: Map<string, string>) => ReactNode }
> = {
  user: { className: "hide-narrow", cell: (job, names) => names.get(job.createdById) },
  started: { className: "hide-narrow", cell: (job) => formatWhen(job.createdDate) },
  status: {
    cell: (job) => (
      <span className="state" data-state={job.state}>
        {STATUS[job.state]}
      </span>
    ),
  },
  bulkApi: { className: "hide-narrow", cell: bulkVersion },
  apiVersion: { className: "hide-narrow", cell: (job) => job.apiVersion.toFixed(1) },
  succeeded: {
    className: "num",
    cell: ({ kind, numberRecordsProcessed: processed, numberRecordsFailed = 0 }) =>
      processed !== undefined &&
      (processed - (kind === "load" ? numberRecordsFailed : 0)).toLocaleString(),
  },
  failed: {
    className: "num",
    cell: (job) => (job.kind === "load" ? job.numberRecordsFailed?.toLocaleString() : undefined),
  },
};

interface Props {
  connection: Connection;
  apiPath: string;
  /** The current user, once known; without it all users' jobs are listed. */
  userId?: string;
  /** The list is read each time the page is opened. */
  active: boolean;
  columns: JobColumn[];
  /** How often running jobs are asked about; 0 leaves it to Refresh. */
  updateSeconds: number;
  /** Whether 1.0 results are saved joined with the uploaded rows. */
  joinResults: boolean;
}

export function JobsPage(props: Props) {
  const { connection, apiPath, userId, active, columns, updateSeconds, joinResults } = props;
  const history = useMemo(() => jobHistory(connection, apiPath), [connection, apiPath]);
  /** Every job, as last listed. */
  const [all, setAll] = useState<HistoryJob[]>();
  /** The rows of the table: matching jobs with their record counts. */
  const [shown, setShown] = useState<HistoryJob[]>([]);
  const [names, setNames] = useState(new Map<string, string>());
  const [days, setDays] = useState<DayRange>();
  const [count, setCount] = useState(PAGE);
  const [kind, setKind] = useState<HistoryJob["kind"]>();
  const [onlyMine, setOnlyMine] = useState(true);
  const [refreshes, setRefreshes] = useState(0);
  const [listing, setListing] = useState(false);
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const createdById = onlyMine ? userId : undefined;

  useLeaveWarning(downloading);

  // The list is read when the page is opened and on Refresh. Filters work on what was read.
  useEffect(() => {
    if (!active) return;
    let current = true;
    setListing(true);
    history.list().then(
      (jobs) => {
        if (!current) return;
        setAll(jobs);
        setListing(false);
        // Without names the list is still of use, so a failure here stays quiet.
        history.userNames(jobs).then(setNames, () => {});
      },
      (e: Error) => {
        if (!current) return;
        setError(e.message);
        setListing(false);
      },
    );
    return () => {
      current = false;
    };
  }, [history, active, refreshes]);

  const matching = useMemo(
    () => all && filterJobs(all, { kind, createdById, days }),
    [all, kind, createdById, days],
  );

  useEffect(() => {
    if (!matching) return;
    let current = true;
    setReading(true);
    Promise.all(matching.slice(0, count).map(history.details)).then((jobs) => {
      if (!current) return;
      setShown(jobs);
      setReading(false);
    });
    return () => {
      current = false;
    };
  }, [history, matching, count]);

  const loading = listing || reading;

  // If the user asked for it: while a listed job is running, ask about it again, and it only.
  useEffect(() => {
    const unfinished = shown.filter((job) => !isFinished(job));
    if (!active || !updateSeconds || !unfinished.length) return;
    const timer = setInterval(async () => {
      if (document.hidden) return;
      const latest = await Promise.all(unfinished.map(history.details));
      setShown((jobs) => jobs.map((job) => latest.find((l) => l.id === job.id) ?? job));
    }, updateSeconds * 1000);
    return () => clearInterval(timer);
  }, [history, active, shown, updateSeconds]);

  const refresh = () => {
    setError("");
    setRefreshes((n) => n + 1);
  };

  /** Run one action at a time, showing what went wrong. */
  async function act(action: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    setError("");
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
    setDownloading(false);
  }

  function abort(job: HistoryJob) {
    const kept = job.kind === "load" ? " Records already processed are not rolled back." : "";
    if (!confirm(`Abort "${jobTitle(job)}", job ${job.id}?${kept}`)) return;
    act(async () => {
      try {
        await history.abort(job);
        setMessage(`Aborted job ${job.id}`);
      } finally {
        setRefreshes((n) => n + 1); // Also when refused: the job has likely moved on.
      }
    });
  }

  function downloadLoad(job: HistoryJob, parts: AsyncIterable<Response>, suffix: string) {
    act(async () => {
      const file = `${job.object}-${job.operation}-${suffix}.csv`;
      setDownloading(true);
      await downloadCsv(file, parts);
      setMessage(`Downloaded ${file}`);
    });
  }

  function downloadExport(job: HistoryJob) {
    act(async () => {
      const file = `${job.object}-export.csv`;
      let records = 0;
      setDownloading(true);
      await downloadCsv(file, history.exportResults(job, (n) => (records += n)));
      setMessage(`Downloaded ${records.toLocaleString()} records as ${file}`);
      setError(countMismatch(job.numberRecordsProcessed, records));
    });
  }

  /** The result files a finished job offers. */
  function downloads(job: HistoryJob) {
    if (job.kind === "export") {
      return job.state === "JobComplete"
        ? [{ label: "Records", download: () => downloadExport(job) }]
        : [];
    }
    const failed = job.numberRecordsFailed ?? 0;
    const succeeded = (job.numberRecordsProcessed ?? 0) - failed;
    const files = [];
    if (failed > 0) {
      files.push({
        label: plural(failed, "failed row"),
        download: () => downloadLoad(job, history.loadResults(job, "failedResults"), "failed"),
      });
    }
    if (succeeded > 0) {
      files.push({
        label: plural(succeeded, "successful row"),
        download: () => downloadLoad(job, history.loadResults(job, "successfulResults"), "successful"),
      });
    }
    if (job.state !== "JobComplete") {
      files.push({
        label: "Unprocessed rows",
        download: () => downloadLoad(job, history.loadResults(job, "unprocessedrecords"), "unprocessed"),
      });
    }
    if (joinResults || bulkVersion(job) !== "1.0" || !files.length) return files;
    return (["uploaded", "results"] as const).map((file) => ({
      label: file === "uploaded" ? "Uploaded rows" : "Results",
      download: () => downloadLoad(job, history.separateFile(job, file), file),
    }));
  }

  function actions(job: HistoryJob) {
    // Closed is a 1.0 job that could not be read, so there is no telling what it offers.
    if (job.state === "Closed") return null;
    if (!isFinished(job)) {
      return (
        <button disabled={busy} onClick={() => abort(job)}>
          Abort
        </button>
      );
    }
    // Only 1.0 has other formats, and only CSV files can be saved as one table.
    if (job.contentType && job.contentType !== "CSV") {
      return (
        <span className="muted" title="Only the results of CSV jobs can be downloaded">
          {job.contentType} job
        </span>
      );
    }
    const files = downloads(job);
    if (!files.length) return null;
    if (job.kind === "export") {
      return (
        <button disabled={busy} onClick={files[0]!.download}>
          Download
        </button>
      );
    }
    const menu = `download-${job.id}`;
    return (
      <>
        <button disabled={busy} popoverTarget={menu}>
          Download
        </button>
        <div id={menu} popover="auto" className="menu">
          {files.map((file) => (
            <button
              key={file.label}
              className="link"
              onClick={(e) => {
                e.currentTarget.parentElement!.hidePopover();
                file.download();
              }}
            >
              {file.label}
            </button>
          ))}
        </div>
      </>
    );
  }

  const problem = shown.find((job) => job.problem)?.problem;
  const results = downloading || message || error || matching?.length === 0 || shown.length > 0;
  /** Nothing to show yet, so the wait is shown where the table will be. */
  const waiting = loading && !results;

  return (
    <>
      <div className="card filters">
        <div>
          <span className="muted">Jobs</span>
          <div className="control">
            <div className="segmented" role="group" aria-label="Jobs shown">
              {KINDS.map(([value, label]) => (
                <button
                  key={label}
                  aria-pressed={kind === value}
                  onClick={() => {
                    setKind(value);
                    setCount(PAGE);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div>
          <span className="muted">Started</span>
          <div className="control">
            <DatePicker
              range={days}
              onChange={(range) => {
                setDays(range);
                setCount(PAGE);
              }}
            />
          </div>
        </div>
        {userId && (
          <div>
            <span className="muted">User</span>
            <div className="control">
              <label className="check">
                <input
                  type="checkbox"
                  checked={onlyMine}
                  onChange={(e) => {
                    setOnlyMine(e.target.checked);
                    setCount(PAGE);
                  }}
                />
                Only mine
              </label>
            </div>
          </div>
        )}
        <div className="control">
          <span className="muted">
            {loading && !waiting ? (
              <>
                <Spinner />
                Loading…
              </>
            ) : (
              "Bulk API jobs of the last 7 days"
            )}
          </span>
          <button className="link" disabled={loading} onClick={refresh}>
            Refresh
          </button>
        </div>
      </div>
      {waiting && (
        <div className="card">
          <p className="muted" role="status">
            <Spinner />
            Loading jobs…
          </p>
        </div>
      )}
      {results && (
        <div className="card">
          {downloading && (
            <p>
              <Spinner />
              Downloading… Keep this tab open.
            </p>
          )}
          {message && <p>{message}</p>}
          {error && <p className="error">{error}</p>}
          {problem && <p className="error">Some jobs could not be read: {problem}</p>}
          {matching?.length === 0 && (
            <p className="muted">
              No {createdById ? "jobs of yours" : "jobs"}
              {days && " on these days"}.{createdById && ' Untick "Only mine" to see everyone\'s.'}
            </p>
          )}
          {!!matching?.length && shown.length > 0 && (
            <div className="table-box jobs">
              <table>
                <thead>
                  <tr>
                    <th>Job</th>
                    {columns.map((column) => (
                      <th key={column} className={COLUMNS[column].className}>
                        {JOB_COLUMNS[column]}
                      </th>
                    ))}
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((job) => (
                    <tr key={job.id}>
                      <td title={job.id}>
                        <strong>{jobTitle(job)}</strong>
                      </td>
                      {columns.map((column) => (
                        <td key={column} className={COLUMNS[column].className}>
                          {COLUMNS[column].cell(job, names)}
                        </td>
                      ))}
                      <td>{actions(job)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {shown.length > 0 && (matching?.length ?? 0) > shown.length && (
            <div className="row">
              <button disabled={loading} onClick={() => setCount((n) => n + PAGE)}>
                Show more
              </button>
              <span className="muted">
                Showing {shown.length} of {matching!.length.toLocaleString()}
              </span>
            </div>
          )}
        </div>
      )}
    </>
  );
}
