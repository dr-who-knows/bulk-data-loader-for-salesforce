import { PALETTES, type PaletteName } from "./palettes";

/** How a Query API export writes the records of a subquery. */
export type ChildRows = "row-per-child" | "row-per-parent";

export interface Preferences {
  palette: PaletteName;
  childRows: ChildRows;
}

export const DEFAULTS: Preferences = { palette: "cloud", childRows: "row-per-child" };

const KEY = "preferences";

/** Only preferences are ever stored. Anything unreadable or unknown falls back. */
export function loadPreferences(storage: Pick<Storage, "getItem"> = localStorage): Preferences {
  let saved: Partial<Preferences> = {};
  try {
    saved = JSON.parse(storage.getItem(KEY) ?? "{}") ?? {};
  } catch {
    // Start over from the defaults.
  }
  return {
    palette: Object.hasOwn(PALETTES, saved.palette ?? "") ? saved.palette! : DEFAULTS.palette,
    childRows: saved.childRows === "row-per-parent" ? "row-per-parent" : DEFAULTS.childRows,
  };
}

export function savePreferences(
  preferences: Preferences,
  storage: Pick<Storage, "setItem"> = localStorage,
) {
  storage.setItem(KEY, JSON.stringify(preferences));
}
