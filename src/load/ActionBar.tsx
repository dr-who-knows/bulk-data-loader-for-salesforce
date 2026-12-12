import { Spinner } from "../ui/Spinner";

export interface Note {
  tone: "error" | "warning" | "muted";
  text: string;
  /** Something is still being read. */
  busy?: boolean;
}

interface Props {
  title: string;
  notes: Note[];
  /** Set when the user has to type the object's name before starting. */
  confirm?: {
    word: string;
    production: boolean;
    value: string;
    onChange: (value: string) => void;
  };
  button: { label: string; danger: boolean; disabled: boolean; onClick: () => void };
}

/** Stays at the bottom of the window: what will happen, why not yet, and the button. */
export function ActionBar({ title, notes, confirm, button }: Props) {
  return (
    <div className="actionbar">
      <div>
        <strong>{title}</strong>
        {notes.map((note) => (
          <div key={note.text} className={note.tone}>
            {note.busy && <Spinner />}
            {note.text}
          </div>
        ))}
      </div>
      <div className="row">
        {confirm && (
          <label className="check">
            {confirm.production && "This is production. "}
            Type {confirm.word}
            <input
              value={confirm.value}
              spellCheck={false}
              onChange={(e) => confirm.onChange(e.target.value)}
            />
          </label>
        )}
        <button
          className={button.danger ? "primary danger" : "primary"}
          disabled={button.disabled}
          onClick={button.onClick}
        >
          {button.label}
        </button>
      </div>
    </div>
  );
}
