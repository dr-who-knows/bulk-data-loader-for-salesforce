import { type ReactNode, useEffect, useMemo, useState } from "react";
import { describeFields, type Field, listObjects, type SObject } from "../salesforce/describe";
import type { Connection } from "../salesforce/http";
import { ingestApi, type JobSpec } from "../salesforce/ingest";
import type { Org } from "../salesforce/org";
import { buildUploads } from "./chunks";
import { type FileSummary, inspectCsv } from "./csv";
import { checkIds } from "./ids";
import {
  autoMap,
  findIdColumn,
  keyFields,
  type Mapping,
  planColumns,
  planDelete,
} from "./mapping";
import { MappingTable } from "./MappingTable";
import { type JobRun, type LoadResult, runLoad } from "./run";
import { RunPanel } from "./RunPanel";

const OPERATIONS = {
  insert: "Insert",
  update: "Update",
  upsert: "Upsert",
  delete: "Delete",
  hardDelete: "Hard delete",
} as const;
type LoadOperation = keyof typeof OPERATIONS;

interface Props {
  connection: Connection;
  apiPath: string;
  org: Org;
  onNewLoad: () => void;
}

export function LoadPage({ connection, apiPath, org, onNewLoad }: Props) {
  const api = useMemo(() => ingestApi(connection, apiPath), [connection, apiPath]);
  const [operation, setOperation] = useState<LoadOperation>("insert");
  const [objects, setObjects] = useState<SObject[]>([]);
  const [objectText, setObjectText] = useState("");
  const [fields, setFields] = useState<Field[]>();
  const [file, setFile] = useState<File>();
  const [summary, setSummary] = useState<FileSummary>();
  const [checked, setChecked] = useState(0);
  const [externalId, setExternalId] = useState("");
  const [edited, setEdited] = useState<Mapping>();
  const [pickedId, setPickedId] = useState<number>();
  /** "" once every ID has been checked and found good. */
  const [idProblem, setIdProblem] = useState<string>();
  const [blankClears, setBlankClears] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [jobs, setJobs] = useState<JobRun[]>([]);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<LoadResult>();
  const [error, setError] = useState("");

  const isDelete = operation === "delete" || operation === "hardDelete";
  const allowed = isDelete ? "deletable" : operation === "insert" ? "createable" : "updateable";
  const choices = objects.filter((o) => o[allowed]);
  const target = choices.find((o) => o.name.toLowerCase() === objectText.trim().toLowerCase());
  const object = target?.name;
  const idColumn = pickedId ?? (summary ? findIdColumn(summary.header) : -1);

  useEffect(() => {
    listObjects(connection, apiPath).then(setObjects, (e: Error) => setError(e.message));
  }, [connection, apiPath]);

  useEffect(() => {
    setFields(undefined);
    if (!object) return;
    let current = true;
    describeFields(connection, apiPath, object).then(
      (list) => current && setFields(list),
      (e: Error) => current && setError(e.message),
    );
    return () => {
      current = false;
    };
  }, [connection, apiPath, object]);

  useEffect(() => {
    setSummary(undefined);
    setChecked(0);
    if (!file) return;
    let current = true;
    inspectCsv(file, (rows) => current && setChecked(rows)).then(
      (s) => current && setSummary(s),
      (e: Error) => current && setError(e.message),
    );
    return () => {
      current = false;
    };
  }, [file]);

  useEffect(() => {
    if (!running) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [running]);

  const automatic = useMemo(
    () => fields && summary && autoMap(summary.header, fields, operation, externalId),
    [fields, summary, operation, externalId],
  );
  const mapping = edited ?? automatic;
  const plan = isDelete
    ? summary && planDelete(idColumn)
    : mapping && fields && planColumns(mapping, fields, operation, externalId, blankClears);

  useEffect(() => {
    setIdProblem(undefined);
    if (!isDelete || !file || !summary || !target || idColumn < 0) return;
    let current = true;
    checkIds(file, summary.delimiter, idColumn, target).then(
      (problem) => current && setIdProblem(problem),
      (e: Error) => current && setError(e.message),
    );
    return () => {
      current = false;
    };
  }, [isDelete, file, summary, target, idColumn]);

  /** Any change to what is loaded starts the mapping and confirmation over. */
  function change(apply: () => void) {
    apply();
    setEdited(undefined);
    setPickedId(undefined);
    setConfirmation("");
    setError("");
  }

  async function start() {
    if (!file || !summary || !plan || !object) return;
    const spec: JobSpec = {
      object,
      operation,
      ...(operation === "upsert" && { externalIdFieldName: externalId }),
    };
    setRunning(true);
    const uploads = buildUploads(file, summary.delimiter, plan.columns);
    setResult(await runLoad(api, spec, uploads, { onUpdate: setJobs }));
    setRunning(false);
  }

  const locked = running || result !== undefined;
  const needsConfirmation = isDelete || org.kind === "production";
  const ready =
    summary &&
    summary.rows > 0 &&
    plan &&
    !plan.problems.length &&
    object !== undefined &&
    (!isDelete || idProblem === "");
  const count = (noun: string) =>
    `${summary?.rows.toLocaleString()} ${noun}${summary?.rows === 1 ? "" : "s"}`;

  return (
    <>
      <fieldset disabled={locked}>
        <label>
          Operation
          <select
            value={operation}
            onChange={(e) => change(() => setOperation(e.target.value as LoadOperation))}
          >
            {Object.entries(OPERATIONS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Object
          <input
            list="objects"
            value={objectText}
            placeholder="Account"
            onChange={(e) => change(() => setObjectText(e.target.value))}
          />
          <datalist id="objects">
            {choices.map((o) => (
              <option key={o.name} value={o.name}>
                {o.label}
              </option>
            ))}
          </datalist>
        </label>
        <label>
          CSV file
          <input
            type="file"
            accept=".csv,.tsv,.txt"
            onChange={(e) => change(() => setFile(e.target.files?.[0]))}
          />
        </label>
        {operation === "upsert" && fields && (
          <label>
            External ID field
            <select value={externalId} onChange={(e) => change(() => setExternalId(e.target.value))}>
              <option value="">Choose…</option>
              {keyFields(fields).map((f) => (
                <option key={f.name} value={f.name}>
                  {f.label} ({f.name})
                </option>
              ))}
            </select>
          </label>
        )}
        {(operation === "update" || operation === "upsert") && (
          <label className="check">
            <input
              type="checkbox"
              checked={blankClears}
              onChange={(e) => {
                setBlankClears(e.target.checked);
                setConfirmation("");
              }}
            />
            Blank cells clear the field (otherwise they are ignored)
          </label>
        )}
        {file && !summary && !error && <p>Checking the file… {checked.toLocaleString()} rows</p>}
        {isDelete && summary && (
          <label>
            Column with record IDs
            <select
              value={idColumn}
              onChange={(e) => {
                setPickedId(Number(e.target.value));
                setConfirmation("");
              }}
            >
              <option value={-1}>Choose…</option>
              {summary.header.map((column, i) => (
                <option key={i} value={i}>
                  {column}
                </option>
              ))}
            </select>
          </label>
        )}
        {!isDelete && summary && fields && mapping && (
          <MappingTable
            summary={summary}
            fields={fields}
            operation={operation}
            externalId={externalId}
            mapping={mapping}
            onChange={(next) => {
              setEdited(next);
              setConfirmation("");
            }}
          />
        )}
      </fieldset>

      {error && <p className="error">{error}</p>}
      {summary?.rows === 0 && <p className="error">The file has a header but no rows.</p>}
      {!locked && plan?.problems.map((p) => <p key={p} className="error">{p}</p>)}
      {!locked && isDelete && summary && target && idColumn >= 0 && idProblem === undefined && !error && (
        <p>Checking the IDs…</p>
      )}
      {!locked && idProblem && <p className="error">{idProblem}</p>}

      {!locked && ready && (
        <Review
          sentence={
            isDelete
              ? `${OPERATIONS[operation]} ${count(`${object} record`)} from ${org.name}.`
              : `${OPERATIONS[operation]} ${count("row")} into ${object} in ${org.name}.`
          }
          skipped={summary.header.filter((_, i) => !plan.columns.some((c) => c.index === i))}
          naCells={
            operation === "update" || operation === "upsert"
              ? plan.columns.reduce((sum, c) => sum + summary.naCounts[c.index]!, 0)
              : 0
          }
        >
          {operation === "delete" && (
            <p className="warning">
              Deleted records go to the Recycle Bin. Their related records may be deleted too.
            </p>
          )}
          {operation === "hardDelete" && (
            <p className="warning">
              Hard delete skips the Recycle Bin and cannot be undone. It needs the "Bulk API Hard
              Delete" permission.
            </p>
          )}
          {needsConfirmation && (
            <label>
              {org.kind === "production" && "This is production. "}Type {object} to confirm
              <input value={confirmation} onChange={(e) => setConfirmation(e.target.value)} />
            </label>
          )}
          <button onClick={start} disabled={needsConfirmation && confirmation !== object}>
            Start
          </button>
        </Review>
      )}

      {locked && summary && object && (
        <RunPanel
          api={api}
          name={`${object}-${operation}`}
          jobs={jobs}
          totalRows={summary.rows}
          result={result}
          onNewLoad={onNewLoad}
        />
      )}
    </>
  );
}

function Review(props: {
  sentence: string;
  skipped: string[];
  naCells: number;
  children: ReactNode;
}) {
  return (
    <section>
      <h2>Review</h2>
      <p>
        <strong>{props.sentence}</strong>
      </p>
      {props.skipped.length > 0 && <p>Columns not sent: {props.skipped.join(", ")}</p>}
      {props.naCells > 0 && (
        <p className="warning">
          {props.naCells === 1
            ? "1 cell contains"
            : `${props.naCells.toLocaleString()} cells contain`}{" "}
          #N/A, which clears the field in Salesforce.
        </p>
      )}
      {props.children}
    </section>
  );
}
