import { useEffect, useMemo, useState } from "react";
import { countMismatch } from "../export/run";
import { plural } from "../load/operations";
import type { Connection } from "../salesforce/http";
import type { ResultKind } from "../salesforce/ingest";
import { isFinished } from "../salesforce/poll";
import { saveCsvAs } from "../ui/saveCsv";
import { useLeaveWarning } from "../ui/useLeaveWarning";
import { DatePicker } from "./DatePicker";
import type { DayRange } from "./days";
import { filterJobs, formatWhen, type HistoryJob, jobHistory, jobTitle, STATUS } from "./history";

const PAGE = 25;
const POLL_MS = 5000;
const KINDS = [
  [undefined, "All"],
  ["load", "Loads"],
  ["export", "Exports"],
] as const;

interface Props {
  connection: Connection;
  apiPath: string;
  /** The current user, once known; without it all users' jobs are listed. */
  userId?: string;
  /** The list is read each time the page is opened. */
  active: boolean;
}

export function JobsPage({ connection, apiPath, userId, active }: Props) {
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
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const createdById = onlyMine ? userId : undefined;

  useLeaveWarning(saving);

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

  // While a listed job is running, ask about it again, and about it only.
  useEffect(() => {
    const unfinished = shown.filter((job) => !isFinished(job));
    if (!active || !unfinished.length) return;
    const timer = setInterval(async () => {
      if (document.hidden) return;
      const latest = await Promise.all(unfinished.map(history.details));
      setShown((jobs) => jobs.map((job) => latest.find((l) => l.id === job.id) ?? job));
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [history, active, shown]);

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
    setSaving(false);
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

  function saveLoad(job: HistoryJob, result: ResultKind, suffix: string) {
    act(async () => {
      const name = `${job.object}-${job.operation}-${suffix}.csv`;
      const file = await saveCsvAs(name, history.loadResults(job, result), () => setSaving(true));
      if (file) setMessage(`Saved ${file}`);
    });
  }

  function saveExport(job: HistoryJob) {
    act(async () => {
      let records = 0;
      const pages = history.exportResults(job, (n) => (records += n));
      const file = await saveCsvAs(`${job.object}-export.csv`, pages, () => setSaving(true));
      if (!file) return;
      setMessage(`Saved ${records.toLocaleString()} records to ${file}`);
      setError(countMismatch(job.numberRecordsProcessed, records));
    });
  }

  /** The result files a finished job offers. */
  function downloads(job: HistoryJob) {
    if (job.kind === "export") {
      return job.state === "JobComplete"
        ? [{ label: "Records", save: () => saveExport(job) }]
        : [];
    }
    const failed = job.numberRecordsFailed ?? 0;
    const succeeded = (job.numberRecordsProcessed ?? 0) - failed;
    const files = [];
    if (failed > 0) {
      files.push({
        label: plural(failed, "failed row"),
        save: () => saveLoad(job, "failedResults", "failed"),
      });
    }
    if (succeeded > 0) {
      files.push({
        label: plural(succeeded, "successful row"),
        save: () => saveLoad(job, "successfulResults", "successful"),
      });
    }
    if (job.state !== "JobComplete") {
      files.push({
        label: "Unprocessed rows",
        save: () => saveLoad(job, "unprocessedrecords", "unprocessed"),
      });
    }
    return files;
  }

  function actions(job: HistoryJob) {
    if (!isFinished(job)) {
      return (
        <button disabled={busy} onClick={() => abort(job)}>
          Abort
        </button>
      );
    }
    const files = downloads(job);
    if (!files.length) return null;
    if (job.kind === "export") {
      return (
        <button disabled={busy} onClick={files[0]!.save}>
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
                file.save();
              }}
            >
              {file.label}
            </button>
          ))}
        </div>
      </>
    );
  }

  return (
    <div className="card">
      <div className="row spread">
        <div className="row">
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
          {userId && (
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
          )}
          <DatePicker
            range={days}
            onChange={(range) => {
              setDays(range);
              setCount(PAGE);
            }}
          />
        </div>
        <div className="row">
          <span className="muted">{loading ? "Loading…" : "Bulk API 2.0 jobs of the last 7 days"}</span>
          <button className="link" disabled={loading} onClick={refresh}>
            Refresh
          </button>
        </div>
      </div>
      {saving && <p>Saving… Keep this tab open.</p>}
      {message && <p>{message}</p>}
      {error && <p className="error">{error}</p>}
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
                <th className="hide-narrow">User</th>
                <th className="hide-narrow">Started</th>
                <th>Status</th>
                <th className="num">Succeeded</th>
                <th className="num">Failed</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shown.map((job) => {
                const processed = job.numberRecordsProcessed;
                const failed = job.kind === "load" ? job.numberRecordsFailed : undefined;
                return (
                  <tr key={job.id}>
                    <td title={job.id}>
                      <strong>{jobTitle(job)}</strong>
                    </td>
                    <td className="hide-narrow">{names.get(job.createdById)}</td>
                    <td className="hide-narrow">{formatWhen(job.createdDate)}</td>
                    <td>
                      <span className="state" data-state={job.state}>
                        {STATUS[job.state]}
                      </span>
                    </td>
                    <td className="num">
                      {processed !== undefined && (processed - (failed ?? 0)).toLocaleString()}
                    </td>
                    <td className="num">{failed?.toLocaleString()}</td>
                    <td>{actions(job)}</td>
                  </tr>
                );
              })}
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
  );
}
