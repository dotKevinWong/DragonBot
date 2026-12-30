import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// The contrast of the colour tokens in globals.css, in the pairs the dashboard uses (WCAG 2: 4.5:1 for
// text, 3:1 for the edges of fields), and that the components use the tokens.

const SRC = fileURLToPath(new URL("../../src/", import.meta.url));
const css = readFileSync(`${SRC}app/globals.css`, "utf8");

type Rgb = [number, number, number];
function token(name: string): Rgb {
  const value = new RegExp(`--color-dc-${name}: #([0-9a-f]{6});`).exec(css)?.[1];
  if (!value) throw new Error(`no colour dc-${name}`);
  return [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16)) as Rgb;
}
const WHITE: Rgb = [255, 255, 255];

/** `color` at `alpha` over `under`, as Tailwind's /20 does. */
const over = (color: Rgb, under: Rgb, alpha: number): Rgb => color.map((c, i) => c * alpha + under[i]! * (1 - alpha)) as Rgb;
const luminance = (rgb: Rgb): number => {
  const [r, g, b] = rgb.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
function contrast(a: Rgb, b: Rgb): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

const SURFACES = ["bg-primary", "bg-secondary", "bg-tertiary", "bg-floating"];

describe("text", () => {
  it.each(["accent-text", "success-text", "danger-text", "text-secondary", "text-muted"])("dc-%s reads on every surface", (name) => {
    for (const surface of SURFACES) expect(contrast(token(name), token(surface)), surface).toBeGreaterThanOrEqual(4.5);
  });

  it.each(["accent", "success", "danger"])("dc-%s-text reads on its own tint, on every surface a badge or banner is on", (name) => {
    for (const surface of ["bg-primary", "bg-secondary", "bg-tertiary"]) {
      expect(contrast(token(`${name}-text`), over(token(name), token(surface), 0.2)), surface).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(["accent", "accent-hover", "success-fill", "success-fill-hover", "danger-fill", "danger-fill-hover"])("white reads on dc-%s", (name) => {
    expect(contrast(WHITE, token(name))).toBeGreaterThanOrEqual(4.5);
  });
});

describe("fields", () => {
  it.each(["field-border", "field-border-hover", "accent"])("the dc-%s edge shows against the field and what is around it", (name) => {
    for (const surface of ["input", "bg-primary", "bg-secondary"]) expect(contrast(token(name), token(surface)), surface).toBeGreaterThanOrEqual(3);
  });

  it("a feature's Off ring shows", () => {
    expect(contrast(token("off"), token("bg-primary"))).toBeGreaterThanOrEqual(3);
  });
});

describe("the components", () => {
  const files = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f));

  it("use tokens for colours, not raw hex classes", () => {
    for (const file of files) expect(readFileSync(SRC + file, "utf8").match(/-\[#[0-9a-fA-F]+\]/g), file).toBeNull();
  });

  it("don't use a fill colour for text", () => {
    for (const file of files) {
      const lines = readFileSync(SRC + file, "utf8").split("\n").filter((line) => /text-dc-(accent|success|danger)(?!-text)\b/.test(line) && !line.includes("<svg"));
      expect(lines, file).toEqual([]);
    }
  });
});
