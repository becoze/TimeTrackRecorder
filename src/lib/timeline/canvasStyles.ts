// The canvas styles (V3.4 T67 Q13, Q22, Q28; CP-36): the one registry of Sort and Curve. Each style takes
// the rows on screen (out of scope or overnight ones pinned) and returns the moves of the rows it changes;
// the shell holds them as one step, named "Sort - Straight pack (12)". A new style is a row here.
import { compactMetro, trunksAndBranches, turnsThatPay } from "./curveColumns";
import { keepAndDodge, sortColumns, type SortMove, type SortRow } from "./sortColumns";

export type StyleKind = "sort" | "curve";
export type StyleId = "pack" | "dodge" | "metro" | "paying" | "trunks";

export interface CanvasStyle {
  id: StyleId;
  kind: StyleKind;
  name: string;
  run: (rows: SortRow[]) => SortMove[];
}

export const CANVAS_STYLES: readonly CanvasStyle[] = [
  { id: "pack", kind: "sort", name: "Straight pack", run: sortColumns },
  { id: "dodge", kind: "sort", name: "Keep and dodge", run: keepAndDodge },
  { id: "metro", kind: "curve", name: "Compact metro", run: compactMetro },
  { id: "paying", kind: "curve", name: "Turns that pay", run: turnsThatPay },
  { id: "trunks", kind: "curve", name: "Trunks and branches", run: trunksAndBranches },
];

export function styleById(id: StyleId): CanvasStyle {
  return CANVAS_STYLES.find((s) => s.id === id) ?? CANVAS_STYLES[0];
}

/** A run's step name (Q22): "Sort - Straight pack (12)", "Curve - Compact metro (5)". */
export function styleStepName(id: StyleId, count: number): string {
  const s = styleById(id);
  return `${s.kind === "sort" ? "Sort" : "Curve"} - ${s.name} (${count})`;
}

/** Each button's style until one is run (Q20). */
const DEFAULT_STYLE: Record<StyleKind, StyleId> = { sort: "pack", curve: "metro" };

/** A button's rows, in the registry's order. */
export const stylesOf = (kind: StyleKind): CanvasStyle[] => CANVAS_STYLES.filter((s) => s.kind === kind);

/** A stored "last style run" for a button: one of its own styles, else its default. */
export function parseStyle(kind: StyleKind, raw: string | null): StyleId {
  return stylesOf(kind).find((s) => s.id === raw)?.id ?? DEFAULT_STYLE[kind];
}
