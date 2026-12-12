import { useEffect, useMemo, useState } from "react";
import { describeObject, type Field, listObjects, type SObject } from "../salesforce/describe";
import type { Connection } from "../salesforce/http";
import { ingestApi, type JobSpec, type Operation } from "../salesforce/ingest";
import type { Org } from "../salesforce/org";
import { search } from "../ui/search";
import { useLeaveWarning } from "../ui/useLeaveWarning";
import { ActionBar, type Note } from "./ActionBar";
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
import { isDeletion, OPERATIONS, plural } from "./operations";
import { type JobRun, type LoadResult, runLoad } from "./run";
import { RunPanel } from "./RunPanel";
import { Setup } from "./Setup";

/** What "Load another file" keeps. */
export interface Choices {
  operation: Operation;
  objectText: string;
  externalId: string;
}

interface Props {
  connection: Connection;
  apiPath: string;
  org: Org;
  /** This page is the one on screen. */
  active: boolean;
  initial?: Choices;
  onNewLoad: (keep?: Choices) => void;
}

const NONE: SObject[] = [];

export function LoadPage({ connection, apiPath, org, active, initial, onNewLoad }: Props) {
  const api = useMemo(() => ingestApi(connection, apiPath), [connection, apiPath]);
  const [operation, setOperation] = useState<Operation>(initial?.operation ?? "insert");
  /** Undefined until the org has listed them. */
  const [listed, setListed] = useState<SObject[]>();
  const objects = listed ?? NONE;
  const [objectText, setObjectText] = useState(initial?.objectText ?? "");
  const [fields, setFields] = useState<Field[]>();
  const [file, setFile] = useState<File>();
  const [summary, setSummary] = useState<FileSummary>();
  const [checked, setChecked] = useState(0);
  const [externalId, setExternalId] = useState(initial?.externalId ?? "");
  const [edited, setEdited] = useState<Mapping>();
  const [pickedId, setPickedId] = useState<number>();
  /** "" once every ID has been checked and found good. */
  const [idProblem, setIdProblem] = useState<string>();
  const [blankClears, setBlankClears] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [jobs, setJobs] = useState<JobRun[]>([]);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<LoadResult & { seconds: number }>();
  const [error, setError] = useState("");

  const isDelete = isDeletion(operation);
  const allowed = isDelete ? "deletable" : operation === "insert" ? "createable" : "updateable";
  const choices = objects.filter((o) => o[allowed]);
  const named = (list: SObject[]) =>
    list.find((o) => o.name.toLowerCase() === objectText.trim().toLowerCase());
  const target = named(choices);
  const object = target?.name;
  const idColumn = pickedId ?? (summary ? findIdColumn(summary.header) : -1);
  const locked = running || result !== undefined;

  useEffect(() => {
    listObjects(connection, apiPath).then(setListed, (e: Error) => setError(e.message));
  }, [connection, apiPath]);

  useEffect(() => {
    setFields(undefined);
    if (!object) return;
    let current = true;
    describeObject(connection, apiPath, object).then(
      (described) => current && setFields(described.fields),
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

  useLeaveWarning(running);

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

  // A dropped file must never replace the app with the file, whatever page is open.
  useEffect(() => {
    const isFile = (e: DragEvent) => e.dataTransfer?.types.includes("Files");
    const over = (e: DragEvent) => {
      if (isFile(e)) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      if (!isFile(e)) return;
      e.preventDefault();
      const dropped = e.dataTransfer!.files[0];
      if (active && !locked && dropped) change(() => setFile(dropped));
    };
    addEventListener("dragover", over);
    addEventListener("drop", drop);
    return () => {
      removeEventListener("dragover", over);
      removeEventListener("drop", drop);
    };
  }, [active, locked]);

  async function start() {
    if (!file || !summary || !plan || !object) return;
    const spec: JobSpec = {
      object,
      operation,
      ...(operation === "upsert" && { externalIdFieldName: externalId }),
    };
    setRunning(true);
    scrollTo(0, 0);
    const started = Date.now();
    const uploads = buildUploads(file, summary.delimiter, plan.columns);
    const ended = await runLoad(api, spec, uploads, { onUpdate: setJobs });
    setResult({ ...ended, seconds: Math.round((Date.now() - started) / 1000) });
    setRunning(false);
  }

  if (locked && file && summary && object) {
    return (
      <RunPanel
        api={api}
        operation={operation}
        object={object}
        fileName={file.name}
        jobs={jobs}
        totalRows={summary.rows}
        result={result}
        onAgain={() => onNewLoad({ operation, objectText: object, externalId })}
        onStartOver={() => onNewLoad()}
      />
    );
  }

  const { label, noun } = OPERATIONS[operation];
  const known = named(objects);
  let objectProblem = "";
  if (objects.length && objectText.trim() && !target) {
    if (known) objectProblem = `${known.name} does not allow ${label.toLowerCase()}.`;
    else if (!search(choices.map(asOption), objectText).length) {
      objectProblem = `No object matches "${objectText.trim()}".`;
    } else objectProblem = "Choose an object from the list.";
  }

  // Why the load cannot start yet; the first thing still missing.
  let blocker: Note | undefined;
  const missing = (text: string): Note => ({ tone: "muted", text });
  const wrong = (text: string): Note => ({ tone: "error", text });
  // After an error nothing more is coming, so nothing turns.
  const reading = (text: string): Note => ({ tone: "muted", text, busy: !error });
  if (!object) blocker = missing("Choose an object.");
  else if (!file) blocker = missing("Choose a CSV file.");
  else if (!summary && error) blocker = wrong("The file cannot be used.");
  else if (!summary) blocker = reading(`Checking the file… ${checked.toLocaleString()} rows`);
  else if (summary.rows === 0) blocker = wrong("The file has a header but no rows.");
  else if (!plan) blocker = reading(`Reading the fields of ${object}…`);
  else if (plan.problems.length) blocker = wrong(plan.problems.join(" "));
  else if (isDelete && idProblem !== "") {
    blocker = idProblem ? wrong(idProblem) : reading("Checking the IDs…");
  }

  const ready = blocker === undefined;
  const needsConfirmation = ready && (isDelete || org.kind === "production");

  let title = `${label} into Salesforce`;
  if (isDelete) title = `${label} records in Salesforce`;
  if (ready) {
    const amount = plural(summary!.rows, isDelete ? `${object} ${noun}` : noun);
    title = isDelete
      ? `${label} ${amount} from ${org.name}`
      : `${label} ${amount} into ${object} in ${org.name}`;
  }

  const notes: Note[] = blocker ? [blocker] : [];
  if (ready && !isDelete) {
    const skipped = summary!.header.length - plan!.columns.length;
    if (skipped) {
      notes.push({ tone: "warning", text: `${plural(skipped, "column")} will not be sent.` });
    }
    const naCells =
      operation === "insert"
        ? 0
        : plan!.columns.reduce((sum, c) => sum + summary!.naCounts[c.index]!, 0);
    if (naCells) {
      const cells = naCells === 1 ? "1 cell contains" : `${naCells.toLocaleString()} cells contain`;
      notes.push({ tone: "warning", text: `${cells} #N/A, which clears the field in Salesforce.` });
    }
  }
  if (operation === "delete") {
    notes.push({
      tone: "warning",
      text: "Deleted records go to the Recycle Bin. Their related records may be deleted too.",
    });
  }
  if (operation === "hardDelete") {
    notes.push({
      tone: "warning",
      text: 'Hard delete skips the Recycle Bin and cannot be undone. It needs the "Bulk API Hard Delete" permission.',
    });
  }

  return (
    <>
      <Setup
        operation={operation}
        onOperation={(next) => change(() => setOperation(next))}
        objects={choices}
        objectText={objectText}
        onObjectText={(text) => change(() => setObjectText(text))}
        objectProblem={objectProblem}
        loadingObjects={!listed && !error}
        file={file}
        rows={summary?.rows}
        onFile={(next) => change(() => setFile(next))}
      >
        {operation === "upsert" && fields && (
          <label className="extra">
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
        {isDelete && summary && (
          <label className="extra">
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
        {(operation === "update" || operation === "upsert") && (
          <label className="check extra">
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
      </Setup>

      {error && <p className="error">{error}</p>}

      {!isDelete && summary && fields && mapping && (
        <MappingTable
          key={`${object} ${operation}`}
          summary={summary}
          fields={fields}
          operation={operation}
          externalId={externalId}
          mapping={mapping}
          onChange={(next) => {
            setEdited(next);
            setConfirmation("");
          }}
          onMatchAgain={edited && (() => change(() => {}))}
        />
      )}

      <ActionBar
        title={title}
        notes={notes}
        confirm={
          needsConfirmation
            ? {
                word: object!,
                production: org.kind === "production",
                value: confirmation,
                onChange: setConfirmation,
              }
            : undefined
        }
        button={{
          label: ready ? `${label} ${plural(summary!.rows, noun)}` : label,
          danger: isDelete,
          disabled: !ready || (needsConfirmation && confirmation !== object),
          onClick: start,
        }}
      />
    </>
  );
}

const asOption = (o: SObject) => ({ value: o.name, label: o.label });
