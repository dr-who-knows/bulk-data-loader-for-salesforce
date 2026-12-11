import { useState } from "react";
import type { Field } from "../salesforce/describe";
import type { Operation } from "../salesforce/ingest";
import { Picker } from "../ui/Picker";
import type { FileSummary } from "./csv";
import { isWritable, type Mapping, resolveTarget, suggestField } from "./mapping";

interface Props {
  summary: FileSummary;
  fields: Field[];
  operation: Operation;
  externalId: string;
  mapping: Mapping;
  onChange: (mapping: Mapping) => void;
  /** Present once the user has changed the automatic matching. */
  onMatchAgain?: () => void;
}

export function MappingTable(props: Props) {
  const { summary, fields, operation, externalId, mapping, onChange } = props;
  /** The columns kept in view by "Not sent", so that filling one does not remove it. */
  const [only, setOnly] = useState<number[]>();
  const options = fields
    .filter((f) => isWritable(f, operation) || (f.name === "Id" && operation !== "insert"))
    .map((f) => ({ value: f.name, label: f.label }));
  const unsent = summary.header.flatMap((_, i) => (mapping[i]!.trim() ? [] : [i]));
  const shown = only ?? summary.header.map((_, i) => i);
  const total = summary.header.length;

  return (
    <div className="card">
      <div className="row spread">
        <h2>
          {total - unsent.length} of {total} columns will be sent
        </h2>
        <div className="row">
          <div className="segmented" role="group" aria-label="Columns shown">
            <button aria-pressed={!only} onClick={() => setOnly(undefined)}>
              All {total}
            </button>
            <button
              aria-pressed={only !== undefined}
              disabled={!unsent.length && !only}
              onClick={() => setOnly(unsent)}
            >
              Not sent {unsent.length}
            </button>
          </div>
          <button className="link" disabled={!props.onMatchAgain} onClick={props.onMatchAgain}>
            Match again
          </button>
        </div>
      </div>
      <p className="muted">
        Empty a box to skip its column. For a lookup, type Relationship.Field, for example
        Account.External_Id__c.
      </p>
      <table className="mapping">
        <thead>
          <tr>
            <th>Column in file</th>
            <th className="hide-narrow">First two rows</th>
            <th>Salesforce field</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((i) => {
            const column = summary.header[i]!;
            const text = mapping[i]!.trim();
            const resolved = text
              ? resolveTarget(text, fields, operation, externalId)
              : undefined;
            const problem = resolved && "error" in resolved ? resolved.error : "";
            const suggestion = text
              ? undefined
              : suggestField(column, fields, operation, externalId, mapping);
            return (
              <tr key={i} className={text ? undefined : "unsent"}>
                <td>
                  <strong>{column}</strong>
                </td>
                <td className="muted hide-narrow sample">
                  {summary.sample.map((row) => row[i]).join(", ")}
                </td>
                <td>
                  <div className="field">
                    <Picker
                      label={`Field for ${column}`}
                      hideLabel
                      text={mapping[i]!}
                      options={options}
                      onText={(next) => onChange(mapping.with(i, next))}
                      placeholder="Not sent"
                      invalid={problem !== ""}
                      empty={text.includes(".") ? undefined : `No field matches "${text}".`}
                    />
                    {suggestion && (
                      <button
                        className="link"
                        onClick={() => onChange(mapping.with(i, suggestion.name))}
                      >
                        Use {suggestion.label}
                      </button>
                    )}
                  </div>
                  {problem && <div className="error">{problem}</div>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
