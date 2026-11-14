/**
 * The property editor's motion (V3.4 T59, check CHK-2): the note's fold of the band and its sheet,
 * Colour's grid, fade and chevron, and the recolour of the band and the line, written out as CSS
 * variables set once on the editor. On the delete's curve (rare-ui's EASE); reduced motion (the
 * app's switch or the OS) makes every duration 0.
 */
import { EASE } from "./deleteMotion";

/** Durations, ms. */
const EDITOR_MS = { fold: 420, grow: 300, fade: 200, turn: 300, recolour: 400 } as const;

export function editorMotionCssVars(still: boolean): Record<string, string> {
  const ms = (n: number) => `${still ? 0 : n}ms`;
  return {
    "--ed-ease": EASE,
    "--ed-fold-ms": ms(EDITOR_MS.fold),
    "--ed-grow-ms": ms(EDITOR_MS.grow),
    "--ed-fade-ms": ms(EDITOR_MS.fade),
    "--ed-turn-ms": ms(EDITOR_MS.turn),
    "--ed-recolour-ms": ms(EDITOR_MS.recolour),
  };
}
