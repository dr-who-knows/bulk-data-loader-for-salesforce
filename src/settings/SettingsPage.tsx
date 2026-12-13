import { PALETTES, type PaletteName } from "./palettes";
import {
  type ChildRows,
  JOB_COLUMNS,
  type JobColumn,
  JOB_UPDATES,
  type JobUpdates,
  type Preferences,
  TEXT_SIZES,
  type TextSize,
} from "./preferences";

const CHILD_ROWS: Record<ChildRows, [label: string, example: string]> = {
  "row-per-child": ["One row per child record", "Acme, Smith / Acme, Jones"],
  "row-per-parent": ["One row per parent record", 'Acme, [{"LastName":"Smith"},{"LastName":"Jones"}]'],
};

interface Props {
  preferences: Preferences;
  onChange: (preferences: Preferences) => void;
}

export function SettingsPage({ preferences, onChange }: Props) {
  const { seconds } = JOB_UPDATES[preferences.jobUpdates];

  function showColumn(column: JobColumn, shown: boolean) {
    const jobColumns = (Object.keys(JOB_COLUMNS) as JobColumn[]).filter((key) =>
      key === column ? shown : preferences.jobColumns.includes(key),
    );
    onChange({ ...preferences, jobColumns });
  }

  return (
    <>
      <div className="card group">
        <h2>Appearance</h2>
        <fieldset>
          <legend>Colours</legend>
          {(Object.keys(PALETTES) as PaletteName[]).map((name) => {
            const { label, colours } = PALETTES[name];
            return (
              <label key={name} className="choice">
                <input
                  type="radio"
                  name="palette"
                  checked={preferences.palette === name}
                  onChange={() => onChange({ ...preferences, palette: name })}
                />
                <span className="name">{label}</span>
                <span className="swatches" aria-hidden="true">
                  {[colours.nav, colours.page, colours.accent, colours.production].map(([light], i) => (
                    <i key={i} style={{ background: light }} />
                  ))}
                </span>
              </label>
            );
          })}
        </fieldset>
        <fieldset>
          <legend>Text size</legend>
          {(Object.keys(TEXT_SIZES) as TextSize[]).map((size) => (
            <label key={size} className="choice">
              <input
                type="radio"
                name="textSize"
                checked={preferences.textSize === size}
                onChange={() => onChange({ ...preferences, textSize: size })}
              />
              {TEXT_SIZES[size].label}
            </label>
          ))}
        </fieldset>
      </div>
      <div className="card group">
        <h2>Export</h2>
        <p className="muted">Preview uses the Query API, 1 call.</p>
        <fieldset>
          <legend>Subquery results with the Query API</legend>
          {(Object.keys(CHILD_ROWS) as ChildRows[]).map((value) => {
            const [label, example] = CHILD_ROWS[value];
            return (
              <label key={value} className="choice">
                <input
                  type="radio"
                  name="childRows"
                  checked={preferences.childRows === value}
                  onChange={() => onChange({ ...preferences, childRows: value })}
                />
                {label}
                <span className="muted mono">{example}</span>
              </label>
            );
          })}
        </fieldset>
      </div>
      <div className="card group">
        <h2>Jobs</h2>
        <fieldset>
          <legend>Table columns</legend>
          {(Object.keys(JOB_COLUMNS) as JobColumn[]).map((column) => (
            <label key={column} className="choice">
              <input
                type="checkbox"
                checked={preferences.jobColumns.includes(column)}
                onChange={(e) => showColumn(column, e.target.checked)}
              />
              {JOB_COLUMNS[column]}
            </label>
          ))}
        </fieldset>
        <fieldset>
          <legend>Bulk API 1.0 load results</legend>
          <label className="choice">
            <input
              type="checkbox"
              checked={preferences.joinResults}
              onChange={(e) => onChange({ ...preferences, joinResults: e.target.checked })}
            />
            Join results with uploaded rows
            <span className="muted">Otherwise they download as two files, as Salesforce keeps them.</span>
          </label>
        </fieldset>
        <fieldset>
          <legend>Update running jobs</legend>
          {(Object.keys(JOB_UPDATES) as JobUpdates[]).map((value) => (
            <label key={value} className="choice">
              <input
                type="radio"
                name="jobUpdates"
                checked={preferences.jobUpdates === value}
                onChange={() => onChange({ ...preferences, jobUpdates: value })}
              />
              {JOB_UPDATES[value].label}
            </label>
          ))}
        </fieldset>
        {seconds > 0 && (
          <p className="note">
            This uses your org's daily API limit: one call for each running job on screen every{" "}
            {seconds} seconds, or {3600 / seconds} an hour per job.
          </p>
        )}
      </div>
    </>
  );
}
