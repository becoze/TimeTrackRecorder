import { EASE } from "./deleteMotion";

type Box = Pick<DOMRect, "left" | "top" | "width" | "height">;

export function tagHeaderTiming(opening: boolean) {
  return { duration: opening ? 360 : 260, easing: EASE };
}

// Move the tag up first and the actions sideways first. On the way back the
// actions clear the tag before it grows. Keep the lettering scaled uniformly.
export function tagHeaderFrames(from: Box, to: Box, opening: boolean, textScale?: number) {
  const dx = from.left - to.left + (from.width - to.width) / 2;
  // The activity list grows below its toggle. Anchor that group by its top.
  const isTag = textScale != null;
  const dy = from.top - to.top + (isTag ? (from.height - to.height) / 2 : 0);
  const transform: string[] = [];
  const text: string[] = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const x = opening ? (1 - t) ** 3 : 1 - t ** 3;
    const y = opening === isTag ? (1 - t) ** 2 : 1 - t ** 2;
    const sx = isTag ? 1 + (from.width / to.width - 1) * x : 1;
    const sy = isTag ? 1 + (from.height / to.height - 1) * x : 1;
    transform.push(`translate(${dx * x}px, ${dy * y}px) scale(${sx}, ${sy})`);
    if (textScale != null) {
      const scale = 1 + (textScale - 1) * x;
      text.push(`scale(${scale / sx}, ${scale / sy})`);
    }
  }
  return { transform, text };
}
