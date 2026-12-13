import { describe, expect, it } from "vitest";
import { applyPalette, PALETTES, type PaletteName } from "../src/settings/palettes";
import { DEFAULTS, loadPreferences, savePreferences } from "../src/settings/preferences";

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const luminance = (rgb: number[]) => {
  const [r, g, b] = rgb.map((c) => c / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: number[], b: number[]) =>
  (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);
/** CSS color-mix in srgb. */
const mix = (a: number[], b: number[], share: number) => a.map((c, i) => c * share + b[i]! * (1 - share));

describe("palettes", () => {
  const modes = (Object.keys(PALETTES) as PaletteName[]).flatMap((name) =>
    (["light", "dark"] as const).map((mode) => [name, mode] as const),
  );

  it.each(modes)("%s keeps text readable in %s mode", (name, mode) => {
    const colour = (token: keyof (typeof PALETTES)["cloud"]["colours"]) =>
      channels(PALETTES[name].colours[token][mode === "light" ? 0 : 1]!);
    const muted = mix(colour("ink"), colour("card"), 0.76);
    const tint = mix(colour("page"), colour("card"), 0.55);
    const pairs = {
      "text on page": [colour("ink"), colour("page")],
      "text on panel": [colour("ink"), colour("card")],
      "muted on panel": [muted, colour("card")],
      "muted on page": [muted, colour("page")],
      "table header": [muted, tint],
      "link on panel": [colour("link"), colour("card")],
      "link on page": [colour("link"), colour("page")],
      button: [colour("on-accent"), colour("accent")],
      menu: [colour("nav-ink"), colour("nav")],
      production: [colour("production-ink"), colour("production")],
      sandbox: [colour("sandbox-ink"), colour("sandbox")],
      developer: [colour("developer-ink"), colour("developer")],
      "not sent": [colour("unsent"), colour("card")],
      "text on not sent": [colour("ink"), colour("unsent-wash")],
      error: [colour("bad"), colour("card")],
      "error on page": [colour("bad"), colour("page")],
      warning: [colour("warn"), colour("card")],
      "warning note": [colour("ink"), colour("warn-wash")],
    } as const;
    const unreadable = Object.entries(pairs)
      .map(([what, [text, behind]]) => [what, contrast(text, behind)] as const)
      .filter(([, ratio]) => ratio < 4.5);
    expect(unreadable).toEqual([]);
  });

  it("sets one value, or both modes, per variable", () => {
    const set = new Map<string, string>();
    applyPalette("gold", { setProperty: (k, v) => void set.set(k, v!) } as CSSStyleDeclaration);
    expect(set.get("--production")).toBe("#F0B429");
    expect(set.get("--page")).toBe("light-dark(#E8F0F7, #10171E)");
  });
});

describe("preferences", () => {
  const holding = (value: string | null) => ({ getItem: () => value });

  it("keeps what was saved", () => {
    let saved = "";
    savePreferences(
      {
        palette: "pelican",
        textSize: "large",
        childRows: "row-per-parent",
        jobColumns: ["status"],
        jobUpdates: "30s",
        joinResults: false,
      },
      { setItem: (_, value) => (saved = value) },
    );
    expect(loadPreferences(holding(saved))).toEqual({
      palette: "pelican",
      textSize: "large",
      childRows: "row-per-parent",
      jobColumns: ["status"],
      jobUpdates: "30s",
      joinResults: false,
    });
  });

  it("keeps every column turned off, and drops unknown ones", () => {
    const columns = (value: string) => loadPreferences(holding(`{"jobColumns":${value}}`)).jobColumns;
    expect(columns("[]")).toEqual([]);
    expect(columns('["failed","gone","user"]')).toEqual(["user", "failed"]);
  });

  it.each([null, "not json", "null", '{"palette":"toString","textSize":"huge","childRows":"x","jobUpdates":"1s"}'])(
    "falls back to the defaults for %s",
    (value) => expect(loadPreferences(holding(value))).toEqual(DEFAULTS),
  );
});
