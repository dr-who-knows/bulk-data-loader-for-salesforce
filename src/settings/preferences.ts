import { PALETTES, type PaletteName } from "./palettes";

/** How a Query API export writes the records of a subquery. */
export type ChildRows = "row-per-child" | "row-per-parent";

/** The base size, in pixels, that everything on screen is measured in. */
export const TEXT_SIZES = {
  small: { label: "Small", px: 12 },
  medium: { label: "Medium", px: 14 },
  large: { label: "Large", px: 16 },
};
export type TextSize = keyof typeof TEXT_SIZES;

/** The columns of the Jobs table that can be turned off, in the order shown. */
export const JOB_COLUMNS = {
  user: "User",
  started: "Started",
  status: "Status",
  bulkApi: "Bulk API",
  apiVersion: "API version",
  succeeded: "Succeeded",
  failed: "Failed",
};
export type JobColumn = keyof typeof JOB_COLUMNS;
const ALL_JOB_COLUMNS = Object.keys(JOB_COLUMNS) as JobColumn[];

/** How often running jobs on the Jobs page are asked about; 0 is only when the list is read. */
export const JOB_UPDATES = {
  refresh: { label: "Only on Refresh", seconds: 0 },
  "30s": { label: "Every 30 seconds", seconds: 30 },
  "5s": { label: "Every 5 seconds", seconds: 5 },
};
export type JobUpdates = keyof typeof JOB_UPDATES;

export interface Preferences {
  palette: PaletteName;
  textSize: TextSize;
  childRows: ChildRows;
  jobColumns: JobColumn[];
  jobUpdates: JobUpdates;
  /** Whether Bulk API 1.0 results are saved joined with the uploaded rows, as 2.0 saves them. */
  joinResults: boolean;
}

export const DEFAULTS: Preferences = {
  palette: "cloud",
  textSize: "medium",
  childRows: "row-per-child",
  jobColumns: ALL_JOB_COLUMNS.filter((column) => column !== "apiVersion"),
  jobUpdates: "refresh",
  joinResults: true,
};

const KEY = "preferences";

/** Only preferences are ever stored. Anything unreadable or unknown falls back. */
export function loadPreferences(storage: Pick<Storage, "getItem"> = localStorage): Preferences {
  let saved: Partial<Preferences> = {};
  try {
    saved = JSON.parse(storage.getItem(KEY) ?? "{}") ?? {};
  } catch {
    // Start over from the defaults.
  }
  const columns = saved.jobColumns;
  return {
    palette: Object.hasOwn(PALETTES, saved.palette ?? "") ? saved.palette! : DEFAULTS.palette,
    textSize: Object.hasOwn(TEXT_SIZES, saved.textSize ?? "") ? saved.textSize! : DEFAULTS.textSize,
    childRows: saved.childRows === "row-per-parent" ? "row-per-parent" : DEFAULTS.childRows,
    jobColumns: Array.isArray(columns)
      ? ALL_JOB_COLUMNS.filter((column) => columns.includes(column))
      : DEFAULTS.jobColumns,
    jobUpdates: Object.hasOwn(JOB_UPDATES, saved.jobUpdates ?? "")
      ? saved.jobUpdates!
      : DEFAULTS.jobUpdates,
    joinResults: saved.joinResults !== false,
  };
}

export function savePreferences(
  preferences: Preferences,
  storage: Pick<Storage, "setItem"> = localStorage,
) {
  storage.setItem(KEY, JSON.stringify(preferences));
}
