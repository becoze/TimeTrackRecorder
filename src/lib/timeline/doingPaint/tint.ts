// Mixing an activity colour toward white (the Doing pulse, V3.3).

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const h = hex.replace("#", "");
  const n = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const v = Number.parseInt(n.slice(0, 6), 16);
  if (!Number.isFinite(v)) return { r: 174, g: 189, b: 195 };
  return { r: (v >> 16) & 255, g: (v >> 8) & 255, b: v & 255 };
}

/** `colour` moved `whiteAmt` (0–1) toward white. */
export function mixWhite(colour: string, whiteAmt: number): string {
  const { r, g, b } = hexToRgb(colour);
  const t = Math.min(1, Math.max(0, whiteAmt));
  const R = Math.round(r + (255 - r) * t);
  const G = Math.round(g + (255 - g) * t);
  const B = Math.round(b + (255 - b) * t);
  return `rgb(${R},${G},${B})`;
}
