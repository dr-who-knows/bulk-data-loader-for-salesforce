import type { ReactNode } from "react";
import type { SObject } from "../salesforce/describe";
import type { Operation } from "../salesforce/ingest";
import { Picker } from "../ui/Picker";
import { isDeletion, OPERATIONS } from "./operations";

interface Props {
  operation: Operation;
  onOperation: (operation: Operation) => void;
  /** The objects that allow the operation. */
  objects: SObject[];
  objectText: string;
  onObjectText: (text: string) => void;
  objectProblem: string;
  loadingObjects: boolean;
  file?: File;
  /** Set once the file has been checked. */
  rows?: number;
  onFile: (file: File) => void;
  /** Fields that only some operations need. */
  children?: ReactNode;
}

export function Setup(props: Props) {
  const options = props.objects.map((o) => ({ value: o.name, label: o.label }));
  return (
    <div className="card setup">
      <div>
        <span className="muted">Operation</span>
        <div className="segmented" role="group" aria-label="Operation">
          {(Object.keys(OPERATIONS) as Operation[]).map((operation) => (
            <button
              key={operation}
              className={isDeletion(operation) ? "danger" : undefined}
              aria-pressed={operation === props.operation}
              onClick={() => props.onOperation(operation)}
            >
              {OPERATIONS[operation].label}
            </button>
          ))}
        </div>
      </div>
      <div>
        <Picker
          label="Object"
          text={props.objectText}
          options={options}
          onText={props.onObjectText}
          placeholder="Search by name"
          invalid={props.objectProblem !== ""}
          loading={props.loadingObjects}
          empty={`No object matches "${props.objectText}".`}
        />
        {props.objectProblem && <div className="error">{props.objectProblem}</div>}
      </div>
      <div>
        <span className="muted">File</span>
        <div className="drop">
          {props.file ? (
            <span>
              <strong>{props.file.name}</strong>{" "}
              <span className="muted">
                {props.rows !== undefined && `${props.rows.toLocaleString()} rows`}
              </span>
            </span>
          ) : (
            <span className="muted">Drop a CSV file here</span>
          )}
          <label className="button">
            {props.file ? "Change" : "Choose file"}
            <input
              type="file"
              className="sr-only"
              accept=".csv,.tsv,.txt"
              onChange={(e) => {
                const file = e.target.files?.[0];
                // Cleared so that choosing the same file again reads it again.
                e.target.value = "";
                if (file) props.onFile(file);
              }}
            />
          </label>
        </div>
      </div>
      {props.children}
    </div>
  );
}
