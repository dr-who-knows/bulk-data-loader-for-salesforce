import { useEffect, useMemo, useRef, useState } from "react";
import { plural } from "../load/operations";
import type { Connection } from "../salesforce/http";
import { queryApi, restQueryApi } from "../salesforce/query";
import { schemaCache } from "../salesforce/schema";
import type { ChildRows } from "../settings/preferences";
import { pickCsv, writeCsv } from "../ui/saveCsv";
import { Spinner } from "../ui/Spinner";
import { useLeaveWarning } from "../ui/useLeaveWarning";
import { hasMoreChildren, headers, shapeOf, toRows } from "./rows";
import { countMismatch, queryPages, resultPages, runQuery } from "./run";
import { bulkBlockers, fromName, parse, selectList } from "./soql";
import { SoqlEditor } from "./SoqlEditor";
import { Splitter } from "./Splitter";

const PREVIEW_ROWS = 2000;
const APIS = {
  bulk: { label: "Bulk", hint: "For large exports. Runs as a job, listed under Jobs." },
  query: {
    label: "Query",
    hint: "Runs any query. Uses one API call for each 2,000 records or fewer. No job.",
  },
};
type Api = keyof typeof APIS;

interface Preview {
  /** What was asked, to tell when the results no longer match the screen. */
  query: string;
  includeDeleted: boolean;
  total: number;
  countOnly: boolean;
  header: string[];
  rows: string[][];
  /** There are more rows than shown. */
  partial: boolean;
  /** Some records have more child records than were fetched. */
  childrenCut: boolean;
}

interface Outcome {
  saved?: string;
  error?: string;
}

interface Props {
  connection: Connection;
  apiPath: string;
  childRows: ChildRows;
}

export function ExportPage({ connection, apiPath, childRows }: Props) {
  const bulk = useMemo(() => queryApi(connection, apiPath), [connection, apiPath]);
  const rest = useMemo(() => restQueryApi(connection, apiPath), [connection, apiPath]);
  const schema = useMemo(() => schemaCache(connection, apiPath), [connection, apiPath]);

  const [query, setQuery] = useState("");
  const [includeDeleted, setIncludeDeleted] = useState(false);
  const [api, setApi] = useState<Api>("bulk");
  const [blockers, setBlockers] = useState<string[]>([]);
  const [preview, setPreview] = useState<Preview>();
  const [previewing, setPreviewing] = useState(false);
  const [previewError, setPreviewError] = useState("");
  /** What the export is doing; "" when it is not running. */
  const [status, setStatus] = useState("");
  const [outcome, setOutcome] = useState<Outcome>({});
  /** A finished query waiting for a click that lets Chrome write the file. */
  const [held, setHeld] = useState<{ file: string; save: () => Promise<void> }>();

  const queryBox = useRef<HTMLDivElement>(null);
  /** In pixels, once the handle has been dragged. */
  const [queryHeight, setQueryHeight] = useState<number>();

  const busy = status !== "";
  useLeaveWarning(busy || held !== undefined);

  const text = query.trim();
  const countOnly = useMemo(() => selectList(text).some((item) => item.kind === "count"), [text]);

  useEffect(() => {
    let current = true;
    const name = fromName(parse(text));
    // The fields are only needed to spot compound ones, so a failure here stays quiet.
    (name ? schema.describe(name).catch(() => undefined) : Promise.resolve(undefined)).then(
      (object) => current && setBlockers(text ? bulkBlockers(text, object?.fields) : []),
    );
    return () => {
      current = false;
    };
  }, [schema, text]);

  const blocked = api === "bulk" && blockers.length > 0;

  async function runPreview(asked: string) {
    const text = asked.trim();
    if (!text || previewing) return;
    setPreviewing(true);
    setPreviewError("");
    try {
      // Only ever the first batch.
      const batch = await rest.first(text, includeDeleted);
      const shape = shapeOf(selectList(text), batch.records);
      const rows = batch.records.flatMap((record) => toRows(record, shape, childRows));
      setPreview({
        query: text,
        includeDeleted,
        total: batch.totalSize,
        countOnly: selectList(text).some((item) => item.kind === "count"),
        header: headers(shape, childRows),
        rows: rows.slice(0, PREVIEW_ROWS),
        partial: !batch.done || rows.length > PREVIEW_ROWS,
        childrenCut: batch.records.some((record) => hasMoreChildren(record, shape)),
      });
    } catch (e) {
      setPreview(undefined);
      setPreviewError((e as Error).message);
    }
    setPreviewing(false);
  }

  /** Run one step of an export, showing what went wrong. */
  async function step(action: () => Promise<void>) {
    try {
      await action();
    } catch (e) {
      setOutcome({ error: (e as Error).message });
    }
    setStatus("");
  }

  function exportCsv() {
    setOutcome({});
    setHeld(undefined);
    step(async () => {
      const name = fromName(parse(text)) ?? "query";
      // Asked first: the click that allows it will be long gone after the query.
      const file = await pickCsv(`${name}-export.csv`);
      if (!file) return;
      setStatus("Running the query in Salesforce…");

      let records = 0;
      let expected: number | undefined;
      const count = (more: number) => {
        records += more;
        const of = expected === undefined ? "" : ` of ${expected.toLocaleString()}`;
        setStatus(`Saving… ${records.toLocaleString()}${of} records. Keep this tab open.`);
      };

      let pages: () => AsyncIterable<Response>;
      if (api === "bulk") {
        const job = await runQuery(bulk, text, includeDeleted, {
          onUpdate: ({ state, numberRecordsProcessed = 0 }) =>
            setStatus(
              `Running the query in Salesforce… ${state}, ` +
                `${numberRecordsProcessed.toLocaleString()} records so far`,
            ),
        });
        if (job.state !== "JobComplete") {
          throw new Error(`The query ended as ${job.state}. ${job.errorMessage ?? ""}`);
        }
        expected = job.numberRecordsProcessed;
        pages = () => resultPages(bulk, job.id, count);
      } else {
        pages = () =>
          queryPages(rest, text, includeDeleted, childRows, {
            onTotal: (total) => (expected = total),
            onRecords: count,
          });
      }

      const write = async () => {
        records = 0;
        await writeCsv(file, pages());
        setHeld(undefined);
        const saved = `Saved ${plural(records, "record")} to ${file.name}`;
        setOutcome({ saved, error: countMismatch(expected, records) });
      };
      try {
        await write();
      } catch (error) {
        const { name } = error as Error;
        if (name !== "NotAllowedError" && name !== "SecurityError") throw error;
        const permitted = file as { requestPermission?: (o: object) => Promise<unknown> };
        setHeld({
          file: file.name,
          save: async () => {
            await permitted.requestPermission?.({ mode: "readwrite" });
            await write();
          },
        });
      }
    });
  }

  const stale =
    preview !== undefined &&
    (preview.query !== text || preview.includeDeleted !== includeDeleted);

  return (
    <>
      <div className="card">
        <div ref={queryBox} className="query-box" style={{ height: queryHeight }}>
          <SoqlEditor schema={schema} onChange={setQuery} onPreview={runPreview} />
        </div>
        <div className="row spread export-bar">
          <div className="row">
            <span className="muted">API</span>
            <div className="segmented" role="group" aria-label="API">
              {(Object.keys(APIS) as Api[]).map((key) => (
                <button key={key} aria-pressed={api === key} onClick={() => setApi(key)}>
                  {APIS[key].label}
                </button>
              ))}
            </div>
            <label className="check muted">
              <input
                type="checkbox"
                checked={includeDeleted}
                onChange={(e) => setIncludeDeleted(e.target.checked)}
              />
              Include deleted and archived records
            </label>
          </div>
          <div className="row">
            <span className="muted">
              <kbd>{navigator.platform.startsWith("Mac") ? "⌘" : "Ctrl"}</kbd> <kbd>Enter</kbd> to
              preview
            </span>
            <button disabled={!text || previewing} onClick={() => runPreview(query)}>
              Preview
            </button>
            <button
              className="primary"
              disabled={!text || busy || blocked || countOnly}
              onClick={exportCsv}
            >
              Export to CSV
            </button>
          </div>
        </div>
        <p className="muted">{APIS[api].hint}</p>
        {blocked && (
          <p className="note">
            The Bulk API cannot run {blockers.join(", ")}.{" "}
            <button className="link" onClick={() => setApi("query")}>
              Use the Query API
            </button>
          </p>
        )}
        {countOnly && (
          <p className="note">COUNT() returns only a number, so there is nothing to export.</p>
        )}
        {status && (
          <p role="status">
            <Spinner />
            {status}
          </p>
        )}
        {held && (
          <p className="note">
            Chrome needs a click before it writes {held.file}.{" "}
            <button disabled={busy} onClick={() => step(held.save)}>
              Save
            </button>
          </p>
        )}
        {outcome.saved && <p role="status">{outcome.saved}</p>}
        {outcome.error && <p className="error message">{outcome.error}</p>}
      </div>
      <Splitter resizes={queryBox} onHeight={setQueryHeight} />

      {previewing && (
        <p className="muted">
          <Spinner />
          Previewing…
        </p>
      )}
      {previewError && <p className="error message">{previewError}</p>}
      {preview && <PreviewTable preview={preview} stale={stale} />}
    </>
  );
}

function PreviewTable({ preview, stale }: { preview: Preview; stale: boolean }) {
  const { total, rows, header, partial, childrenCut, countOnly } = preview;
  return (
    <div className="card">
      <p>
        <strong>
          {countOnly
            ? `COUNT() is ${total.toLocaleString()}.`
            : `${plural(total, "record")} ${total === 1 ? "matches" : "match"}.`}
        </strong>{" "}
        {partial && (
          <span className="muted">Showing the first {plural(rows.length, "row")}.</span>
        )}{" "}
        {childrenCut && (
          <span className="muted">
            Some records have more child records; an export includes them all.
          </span>
        )}{" "}
        {stale && <span className="warning">The query has changed since this preview.</span>}
      </p>
      {!countOnly && rows.length > 0 && (
        <div className={stale ? "table-box preview stale" : "table-box preview"}>
          <table>
            <thead>
              <tr>
                {header.map((name, i) => (
                  <th key={i}>{name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={i}>
                  {row.map((value, j) => (
                    <td key={j} title={value}>
                      {value}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
