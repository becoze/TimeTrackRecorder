export const CLOCK_SKINS = ["Original", "Flip", "Tide", "Orbit", "Dot Matrix", "Turntable"] as const;
export type ClockSkin = typeof CLOCK_SKINS[number];

export function parseClockSkin(raw: string | null): ClockSkin {
  return CLOCK_SKINS.find(name => name === raw) ?? "Flip";
}

// Same proportions as the approved 240-unit faces, expressed as percentages of the dial.
export function clockRing(skin: ClockSkin) {
  const outer = skin === "Orbit" ? 109 / 2.4 : 47.6;
  const width = { Original: 11.52, Flip: 8, Tide: 9, Orbit: 7, "Dot Matrix": 8, Turntable: 7 }[skin] / 2.4;
  return { outer, width, middle: outer - width / 2 };
}
