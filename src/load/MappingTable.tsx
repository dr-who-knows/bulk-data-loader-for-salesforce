import type { Field } from "../salesforce/describe";
import type { Operation } from "../salesforce/ingest";
import type { FileSummary } from "./csv";
import { isWritable, type Mapping, resolveTarget } from "./mapping";

interface Props {
  summary: FileSummary;
  fields: Field[];
  operation: Operation;
  externalId: string;
  mapping: Mapping;
  onChange: (mapping: Mapping) => void;
}

export function MappingTable({ summary, fields, operation, externalId, mapping, onChange }: Props) {
  const options = fields.filter(
    (f) => isWritable(f, operation) || (f.name === "Id" && operation !== "insert"),
  );
  return (
    <section>
      <h2>Columns</h2>
      <p className="hint">
        Empty a box to skip its column. For a lookup, type Relationship.Field, for example
        Account.External_Id__c.
      </p>
      <datalist id="fields">
        {options.map((f) => (
          <option key={f.name} value={f.name}>
            {f.label}
          </option>
        ))}
      </datalist>
      <table>
        <thead>
          <tr>
            <th>Column in file</th>
            <th>First row</th>
            <th>Salesforce field</th>
          </tr>
        </thead>
        <tbody>
          {summary.header.map((column, i) => {
            const text = mapping[i]!.trim();
            const resolved = text
              ? resolveTarget(text, fields, operation, externalId)
              : undefined;
            const problem = resolved && "error" in resolved ? resolved.error : "";
            return (
              <tr key={i}>
                <td>{column}</td>
                <td className="sample">{summary.sample[i]}</td>
                <td>
                  <input
                    list="fields"
                    aria-label={`Field for ${column}`}
                    aria-invalid={problem !== ""}
                    placeholder="Skip"
                    value={mapping[i]}
                    onChange={(e) => onChange(mapping.with(i, e.target.value))}
                  />
                  {problem && <div className="error">{problem}</div>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
