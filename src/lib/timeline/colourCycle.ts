/** Mid V2 pick set — V3/canon/colour.md. Cycle never same as previous entry. */

export const COLOUR_CYCLE = [
  "#AEBDC3", // Blue-grey
  "#768BFD", // Periwinkle
  "#67C3E8", // Light blue
  "#F4B357", // Orange
  "#C540B5", // Purple-magenta
  "#F4658C", // Pink
  "#F7D550", // Yellow
  "#A0CE62", // Light green
  "#FF7F55", // Coral-orange
  "#A66FF0", // Lavender
  "#1EACDC", // Cyan-blue
  "#84E2AE", // Mint green
  "#8D4CE3", // Violet
  "#4670F6", // Royal blue
  "#E95ED3", // Bright magenta
  "#EC6B66", // Soft red
  "#A4A4A5", // Grey
  "#B69A8F", // Taupe
  "#62E0C5", // Turquoise
  "#4E4E4E", // Dark grey
] as const;

export function nextColour(previous: string | null | undefined): string {
  if (!previous) return COLOUR_CYCLE[0];
  const idx = COLOUR_CYCLE.findIndex(
    (c) => c.toLowerCase() === previous.toLowerCase(),
  );
  if (idx === -1) return COLOUR_CYCLE[0];
  return COLOUR_CYCLE[(idx + 1) % COLOUR_CYCLE.length];
}

/** Each swatch's name, in the cycle's order (colour.md); the property editor's band shows it (V3.4 T59). */
const COLOUR_NAMES = [
  "Blue-grey", "Periwinkle", "Light blue", "Orange", "Purple-magenta", "Pink", "Yellow", "Light green",
  "Coral-orange", "Lavender", "Cyan-blue", "Mint green", "Violet", "Royal blue", "Bright magenta",
  "Soft red", "Grey", "Taupe", "Turquoise", "Dark grey",
] as const;

/** A swatch's name, or null for a colour outside the cycle (or none). */
export function colourName(hex: string | null): string | null {
  if (!hex) return null;
  const i = COLOUR_CYCLE.findIndex((c) => c.toLowerCase() === hex.toLowerCase());
  return i < 0 ? null : COLOUR_NAMES[i];
}
