/** A colour in light mode and in dark mode. */
type Shades = [light: string, dark: string];

const same = (colour: string): Shades => [colour, colour];

/** Status colours, which no palette changes. */
const SHARED = {
  good: ["#157A62", "#55C7A4"],
  bad: ["#B3261E", "#FF8A80"],
  warn: ["#8A5A00", "#F4C04E"],
  "warn-wash": ["#FFF6DE", "#33290F"],
} satisfies Record<string, Shades>;

const CLOUD = {
  nav: ["#FFFFFF", "#141C25"],
  "nav-ink": ["#2B4358", "#C9D7E3"],
  page: ["#E8F0F7", "#10171E"],
  card: ["#FFFFFF", "#19232D"],
  ink: ["#1F2E3D", "#E6EDF3"],
  line: ["#D3DFE9", "#2C3A47"],
  accent: ["#2570A3", "#6FB5E3"],
  "on-accent": ["#FFFFFF", "#0A1C29"],
  link: ["#2570A3", "#7CC0EB"],
  production: same("#BC4038"),
  "production-ink": same("#FFFFFF"),
  sandbox: same("#2C7A5F"),
  "sandbox-ink": same("#FFFFFF"),
  developer: same("#6655A8"),
  "developer-ink": same("#FFFFFF"),
  /** Columns that will not be sent. */
  unsent: SHARED.warn,
  "unsent-wash": SHARED["warn-wash"],
} satisfies Record<string, Shades>;

type Palette = typeof CLOUD;

/** Where the org card or the buttons are amber or red, "not sent" must look different. */
const PLUM = {
  unsent: ["#8E3A8A", "#E39BDD"],
  "unsent-wash": ["#F8EAF7", "#33202F"],
} satisfies Record<string, Shades>;

const GRAPHITE: Palette = {
  ...CLOUD,
  nav: ["#2C333D", "#252B34"],
  "nav-ink": same("#FFFFFF"),
  page: ["#F2F4F6", "#15181D"],
  card: ["#FFFFFF", "#1E232A"],
  ink: ["#20262E", "#E7EAEE"],
  line: ["#DADFE5", "#323A45"],
  accent: ["#2A66C8", "#7AA7F5"],
  "on-accent": ["#FFFFFF", "#0B1A33"],
  link: ["#2A66C8", "#8BB3F7"],
  production: same("#C23B33"),
  sandbox: same("#23795A"),
  developer: same("#7350B0"),
};

const PELICAN: Palette = {
  ...CLOUD,
  ...PLUM,
  nav: ["#2F4D68", "#1D3144"],
  "nav-ink": same("#FFFFFF"),
  page: ["#F5F6F7", "#14191E"],
  card: ["#FFFFFF", "#1C242C"],
  ink: ["#1E2B36", "#E8EDF1"],
  line: ["#DCE1E5", "#2F3B46"],
  accent: same("#F0A32F"),
  "on-accent": same("#2A1B02"),
  link: ["#1E2B36", "#F4B654"],
  production: same("#B93A3A"),
  sandbox: same("#2B7766"),
  developer: same("#5F5AA6"),
};

const GOLD: Palette = {
  ...CLOUD,
  ...PLUM,
  production: same("#F0B429"),
  "production-ink": same("#17202A"),
};

export const PALETTES = {
  cloud: { label: "Cloud", colours: { ...SHARED, ...CLOUD } },
  graphite: { label: "Graphite", colours: { ...SHARED, ...GRAPHITE } },
  pelican: { label: "Pelican", colours: { ...SHARED, ...PELICAN } },
  gold: { label: "Gold", colours: { ...SHARED, ...GOLD } },
};

export type PaletteName = keyof typeof PALETTES;

/** Set the palette's colours as CSS variables; each follows the system's light or dark mode. */
export function applyPalette(name: PaletteName, style = document.documentElement.style) {
  for (const [token, [light, dark]] of Object.entries(PALETTES[name].colours)) {
    style.setProperty(`--${token}`, light === dark ? light : `light-dark(${light}, ${dark})`);
  }
}
