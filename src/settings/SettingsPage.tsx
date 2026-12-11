import { PALETTES, type PaletteName } from "./palettes";
import { type ChildRows, type Preferences, TEXT_SIZES, type TextSize } from "./preferences";

const CHILD_ROWS: Record<ChildRows, [label: string, example: string]> = {
  "row-per-child": ["One row per child record", "Acme, Smith / Acme, Jones"],
  "row-per-parent": ["One row per parent record", 'Acme, [{"LastName":"Smith"},{"LastName":"Jones"}]'],
};

interface Props {
  preferences: Preferences;
  onChange: (preferences: Preferences) => void;
}

export function SettingsPage({ preferences, onChange }: Props) {
  return (
    <>
      <fieldset className="card">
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
      <fieldset className="card">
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
      <fieldset className="card">
        <legend>Subquery results in a Query API export</legend>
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
    </>
  );
}
