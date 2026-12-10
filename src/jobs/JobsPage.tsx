import { useEffect, useMemo, useState } from "react";
import { countMismatch } from "../export/run";
import type { Connection } from "../salesforce/http";
import type { ResultKind } from "../salesforce/ingest";
import { isFinished } from "../salesforce/poll";
import { saveCsvAs } from "../ui/saveCsv";
import { useLeaveWarning } from "../ui/useLeaveWarning";
import { type HistoryJob, jobHistory } from "./history";

const PAGE = 25;

interface Props {
  connection: Connection;
  apiPath: string;
  /** The list is read each time the tab is opened. */
  active: boolean;
}

export function JobsPage({ connection, apiPath, active }: Props) {
  const history = useMemo(() => jobHistory(connection, apiPath), [connection, apiPath]);
  const [list, setList] = useState<{ jobs: HistoryJob[]; total: number }>();
  const [count, setCount] = useState(PAGE);
  const [refreshes, setRefreshes] = useState(0);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useLeaveWarning(saving);

  useEffect(() => {
    if (!active) return;
    let current = true;
    setLoading(true);
    history.latest(count).then(
      (latest) => {
        if (!current) return;
        setList(latest);
        setLoading(false);
      },
      (e: Error) => {
        if (!current) return;
        setError(e.message);
        setLoading(false);
      },
    );
    return () => {
      current = false;
    };
  }, [history, active, count, refreshes]);

  const refresh = () => setRefreshes((n) => n + 1);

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
    if (!confirm(`Abort job ${job.id}?${kept}`)) return;
    act(async () => {
      try {
        await history.abort(job);
        setMessage(`Aborted job ${job.id}`);
      } finally {
        refresh(); // Also when refused: the job has likely moved on.
      }
    });
  }

  function saveLoad(job: HistoryJob, kind: ResultKind, label: string) {
    act(async () => {
      const name = `${job.object}-${job.operation}-${label}.csv`;
      const file = await saveCsvAs(name, history.loadResults(job, kind), () => setSaving(true));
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

  const actions = (job: HistoryJob) => {
    const button = (label: string, onClick: () => void) => (
      <button disabled={busy} onClick={onClick}>
        {label}
      </button>
    );
    if (!isFinished(job)) return button("Abort", () => abort(job));
    if (job.kind === "export") {
      return job.state === "JobComplete" && button("Save results", () => saveExport(job));
    }
    const failed = job.numberRecordsFailed ?? 0;
    return (
      <>
        {(job.numberRecordsProcessed ?? 0) > failed &&
          button("Save successful", () => saveLoad(job, "successfulResults", "successful"))}
        {failed > 0 && button("Save failed", () => saveLoad(job, "failedResults", "failed"))}
        {job.state !== "JobComplete" &&
          button("Save unprocessed", () => saveLoad(job, "unprocessedrecords", "unprocessed"))}
      </>
    );
  };

  return (
    <>
      <p className="actions">
        <button disabled={loading} onClick={refresh}>
          Refresh
        </button>
        {loading && <span>Loading…</span>}
      </p>
      <p className="hint">Bulk API 2.0 jobs. Salesforce keeps them for about 7 days.</p>
      {saving && <p>Saving… Keep this tab open.</p>}
      {message && <p>{message}</p>}
      {error && <p className="error">{error}</p>}
      {list?.total === 0 && <p>No jobs.</p>}
      {list !== undefined && list.total > 0 && (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Created</th>
                <th>Operation</th>
                <th>Object</th>
                <th>State</th>
                <th>Processed</th>
                <th>Failed</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.jobs.map((job) => (
                <tr key={job.id}>
                  <td>
                    {new Date(job.createdDate).toLocaleString()}
                    <div className="hint">{job.id}</div>
                  </td>
                  <td>{job.operation}</td>
                  <td>{job.object}</td>
                  <td>{job.state}</td>
                  <td>{job.numberRecordsProcessed?.toLocaleString()}</td>
                  <td>{job.numberRecordsFailed?.toLocaleString()}</td>
                  <td>
                    <div className="actions">{actions(job)}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list !== undefined && list.total > list.jobs.length && (
        <p className="actions">
          <button disabled={loading} onClick={() => setCount((n) => n + PAGE)}>
            Show more
          </button>
          <span>
            Showing {list.jobs.length} of {list.total.toLocaleString()}
          </span>
        </p>
      )}
    </>
  );
}
