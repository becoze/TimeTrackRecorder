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
