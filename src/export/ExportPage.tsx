import { type FormEvent, useMemo, useState } from "react";
import type { Connection } from "../salesforce/http";
import { queryApi, type QueryJob } from "../salesforce/query";
import { pickCsvFile, writeCsvParts } from "../ui/saveCsv";
import { useLeaveWarning } from "../ui/useLeaveWarning";
import { resultPages, runQuery } from "./run";

interface Saved {
  file: string;
  records: number;
}

export function ExportPage({ connection, apiPath }: { connection: Connection; apiPath: string }) {
  const api = useMemo(() => queryApi(connection, apiPath), [connection, apiPath]);
  const [query, setQuery] = useState("");
  const [includeDeleted, setIncludeDeleted] = useState(false);
  const [job, setJob] = useState<QueryJob>();
  const [running, setRunning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [written, setWritten] = useState(0);
  const [saved, setSaved] = useState<Saved>();
  const [error, setError] = useState("");

  useLeaveWarning(saving);

  const complete = job?.state === "JobComplete";
  const expected = job?.numberRecordsProcessed;

  /** Results on screen always belong to the query on screen, so an edit clears them. */
  function clear() {
    setJob(undefined);
    setSaved(undefined);
    setError("");
  }

  async function run(event: FormEvent) {
    event.preventDefault();
    clear();
    setRunning(true);
    try {
      await runQuery(api, query.trim(), includeDeleted, { onUpdate: setJob });
    } catch (e) {
      setError((e as Error).message);
    }
    setRunning(false);
  }

  async function save() {
    setSaved(undefined);
    setError("");
    try {
      const handle = await pickCsvFile(`${job!.object}-export.csv`);
      setSaving(true);
      setWritten(0);
      let records = 0;
      const pages = resultPages(api, job!.id, (count) => setWritten((records += count)));
      await writeCsvParts(await handle.createWritable(), pages);
      setSaved({ file: handle.name, records });
    } catch (e) {
      // Closing the file picker is not an error.
      if ((e as Error).name !== "AbortError") setError((e as Error).message);
    }
    setSaving(false);
  }

  return (
    <>
      <form onSubmit={run}>
        <fieldset disabled={running || saving}>
          <label className="query">
            SOQL query
            <textarea
              rows={6}
              spellCheck={false}
              value={query}
              placeholder="SELECT Id, Name FROM Account"
              onChange={(e) => {
                setQuery(e.target.value);
                clear();
              }}
            />
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={includeDeleted}
              onChange={(e) => {
                setIncludeDeleted(e.target.checked);
                clear();
              }}
            />
            Include deleted and archived records
          </label>
          <button disabled={!query.trim()}>Run query</button>
        </fieldset>
      </form>

      {running && (
        <p>
          Running the query in Salesforce…
          {job && ` ${job.state}, ${(expected ?? 0).toLocaleString()} records so far`}
        </p>
      )}
      {job && !running && !complete && (
        <p className="error">
          The query ended as {job.state}. {job.errorMessage}
        </p>
      )}
      {complete && (
        <section>
          <p>
            <strong>{(expected ?? 0).toLocaleString()} records</strong> ready.
          </p>
          <button onClick={save} disabled={saving}>
            Save as CSV
          </button>
          {saving && <p>Saving… {written.toLocaleString()} records. Keep this tab open.</p>}
          {saved && (
            <p>
              Saved {saved.records.toLocaleString()} records to {saved.file}
            </p>
          )}
          {saved && expected !== undefined && saved.records !== expected && (
            <p className="error">
              Salesforce counted {expected.toLocaleString()} records but returned{" "}
              {saved.records.toLocaleString()}. Check the file before relying on it.
            </p>
          )}
        </section>
      )}
      {error && <p className="error">{error}</p>}
    </>
  );
}
