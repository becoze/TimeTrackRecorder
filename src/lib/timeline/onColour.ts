// Text on an activity's colour (V3.4 T59 Q8, Q14; the property editor's band): Paper wherever it
// reaches 3:1 with that colour (WCAG 2's bar for large text), else Ink. The caller passes Paper as
// the tokens give it, so no colour is written here (contract: colours only from tokens).

/** A 3- or 6-digit hex colour's relative luminance (0 black – 1 white). */
export function luminance(hex: string): number {
  const h = hex.trim().replace("#", "");
  const full = h.length === 3 ? [...h].map((c) => c + c).join("") : h.slice(0, 6);
  const n = Number.parseInt(full, 16);
  const channel = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

/** The contrast ratio of two colours, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Paper reads on a colour from this contrast (large text, WCAG 2). */
const PAPER_MIN = 3;

/**
 * Ink or Paper on `colour` (Q14): Paper where it reaches 3:1, else Ink (a colour too light for
 * Paper is always one Ink reads on better); no colour (the neutral Base) takes Ink.
 */
export function onColourOf(colour: string | null, paper: string): "ink" | "paper" {
  if (!colour) return "ink";
  return contrast(colour, paper) >= PAPER_MIN ? "paper" : "ink";
}
