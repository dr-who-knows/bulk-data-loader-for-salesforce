import { useState } from "react";
import { calendarDays, dayDate, type DayRange, keptDays, rangeLabel } from "./days";

interface Props {
  range?: DayRange;
  onChange: (range?: DayRange) => void;
}

/** A calendar for one day or a range: click a day, then optionally a second one. */
export function DatePicker({ range, onChange }: Props) {
  /** The first day of a range still being picked. */
  const [start, setStart] = useState<string>();
  const kept = keptDays();
  const days = calendarDays();

  function pick(day: string) {
    if (start === undefined) {
      setStart(day);
      onChange({ from: day, to: day });
    } else {
      setStart(undefined);
      onChange(day < start ? { from: day, to: start } : { from: start, to: day });
    }
  }

  return (
    <>
      <button popoverTarget="job-dates">{range ? rangeLabel(range) : "Any date"}</button>
      <div
        id="job-dates"
        popover="auto"
        className="menu calendar"
        // Opened again, the next click starts a new choice.
        onToggle={() => setStart(undefined)}
      >
        <strong>
          {new Date().toLocaleDateString([], { month: "long", year: "numeric" })}
        </strong>
        <div className="days">
          {days.slice(0, 7).map((day) => (
            <span key={day} className="muted">
              {dayDate(day).toLocaleDateString([], { weekday: "narrow" })}
            </span>
          ))}
          {days.map((day) => (
            <button
              key={day}
              disabled={day < kept.from || day > kept.to}
              aria-pressed={range !== undefined && day >= range.from && day <= range.to}
              aria-label={dayDate(day).toLocaleDateString([], { dateStyle: "full" })}
              onClick={() => pick(day)}
            >
              {dayDate(day).getDate()}
            </button>
          ))}
        </div>
        <span className="muted">Click a second day for a range.</span>
        <button
          className="link"
          disabled={!range}
          onClick={() => {
            setStart(undefined);
            onChange(undefined);
          }}
        >
          Any date
        </button>
      </div>
    </>
  );
}
