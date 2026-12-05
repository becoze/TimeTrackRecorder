// The solid icon set (V3.2 T26, blueprint §8): one path per glyph in a 16 × 16 box, filled with the
// text colour. Objects are filled with knock-outs of at least 2px; symbols are 2px bars with square
// ends. Paths approved on the judge sheet (TTR-Design/V3/tracks/V3.2-font-layout/refs/icons/
// icon-sheet.html, 2026-11-02; alert, info and success 2026-11-03, V3.2 T50) and copied as they are;
// a new glyph is drawn there first. Pen, type and scroll: V3.4 T52's sheet (TTR-Design/V3/tracks/
// V3.4-polish/refs/TimePicker/glyph-sheet.html, 2026-11-07). Morph pairs share their path commands
// (pen ⇄ success, type ⇄ scroll), so `<Icon morph>` can blend one into the other. Undo, redo and
// history: V3.4 T63's sheet (TTR-Design/V3/tracks/V3.4-polish/refs/UndoHistory/glyph-sheet.html,
// U1 and L1 picked 2026-11-24). The station menus' glyphs: V3.4 T64's playground
// (TTR-Design/V3/tracks/V3.4-polish/scratch/demos/canvas-line/playground.html, picked 2026-11-24);
// play and pause are its P1, the old canvas shapes with rounded corners. Junction mode: the same
// playground's round 3, ring 3 (picked 2026-11-27, V3.4 T65 Q44). Sort: V3.4 T66's sheet
// (TTR-Design/V3/tracks/V3.4-polish/scratch/demos/canvas-line/sort-glyphs.html), S2 picked 2026-12-05.

export type IconName =
  | "chevron"
  | "close"
  | "plus"
  | "minus"
  | "reset"
  | "trash"
  | "filter"
  | "hash"
  | "grip"
  | "alert"
  | "info"
  | "success"
  | "pen"
  | "type"
  | "scroll"
  | "undo"
  | "redo"
  | "history"
  | "up"
  | "down"
  | "now"
  | "spread-up"
  | "spread-down"
  | "play"
  | "pause"
  | "junction"
  | "sort";

type Glyph = {
  d: string;
  rule?: "evenodd";
  /**
   * The same shape in named parts, drawn one `<path>` each (class `icon__part--<name>`) so a parent
   * can move one: the trash's lid tilts open in ui/DeleteButton.vue (V3.4 T57 Q8).
   */
  parts?: readonly { name: string; d: string; rule?: "evenodd" }[];
};

const TRASH_LID = "M6 0h4v2H6Z M2 2h12v2H2Z";
const TRASH_BODY = "M3 6h10l-.75 9h-8.5Z M7 8h2v5H7Z";

export const ICONS: Record<IconName, Glyph> = {
  chevron: { d: "M2.293 5.707 3.707 4.293 8 8.586 12.293 4.293 13.707 5.707 8 11.414Z" },
  close: {
    d: "M3.707 2.293 13.707 12.293 12.293 13.707 2.293 3.707Z M12.293 2.293 13.707 3.707 3.707 13.707 2.293 12.293Z",
  },
  plus: { d: "M7 3h2v4h4v2H9v4H7V9H3V7h4Z" },
  minus: { d: "M3 7h10v2H3Z" },
  reset: { d: "M8 3A6 6 0 1 1 2 9H4A4 4 0 1 0 8 5Z M8 1V7L4.5 4Z" },
  trash: {
    d: `${TRASH_LID} ${TRASH_BODY}`,
    rule: "evenodd",
    parts: [
      { name: "lid", d: TRASH_LID },
      { name: "body", d: TRASH_BODY, rule: "evenodd" },
    ],
  },
  filter: { d: "M2 3h12l-4.5 5.5V13l-3 1.5V8.5Z" },
  hash: { d: "M5 3h2v10H5Z M9 3h2v10H9Z M3 5h10v2H3Z M3 9h10v2H3Z" },
  grip: { d: "M5 3h2v2H5Z M9 3h2v2H9Z M5 7h2v2H5Z M9 7h2v2H9Z M5 11h2v2H5Z M9 11h2v2H9Z" },
  alert: { d: "M7 2h2v8H7Z M7 12h2v2H7Z" },
  info: { d: "M7 2h2v2H7Z M7 6h2v8H7Z" },
  success: { d: "M2.293 8.707 L3.707 7.293 L6 9.586 L12.293 3.293 L13.707 4.707 L6 12.414 Z" },
  pen: { d: "M2 14 L3.121 10.878 L7.54 6.459 L11.96 2.039 L13.961 4.04 L5.122 12.879 Z" },
  type: { d: "M5 1 L11 1 L11 3 L5 3 Z M7 3 L9 3 L9 13 L7 13 Z M5 13 L11 13 L11 15 L5 15 Z" },
  scroll: { d: "M5 3 L11 3 L11 5 L5 5 Z M14 7 L14 9 L2 9 L2 7 Z M5 11 L11 11 L11 13 L5 13 Z" },
  undo: { d: "M1 5 L6 0.5 V4 H10 A5.5 5.5 0 0 1 10 15 H6 V13 H10 A3.5 3.5 0 0 0 10 6 H6 V9.5 Z" },
  redo: { d: "M15 5 L10 0.5 V4 H6 A5.5 5.5 0 0 0 6 15 H10 V13 H6 A3.5 3.5 0 0 1 6 6 H10 V9.5 Z" },
  history: { d: "M2 2h2v2H2Z M6 2h8v2H6Z M1 6h4v4H1Z M6 7h8v2H6Z M2 12h2v2H2Z M6 12h8v2H6Z" },
  up: { d: "M8 3L14 11H2Z" },
  down: { d: "M8 13L2 5H14Z" },
  now: { d: "M1 7h14v2H1Z M8 4a4 4 0 1 1 0 8a4 4 0 1 1 0-8Z" },
  "spread-up": { d: "M8 1L13 7H3Z M8 9.5a3 3 0 1 1 0 6a3 3 0 1 1 0-6Z" },
  "spread-down": { d: "M8 15L3 9H13Z M8 0.5a3 3 0 1 1 0 6a3 3 0 1 1 0-6Z" },
  junction: { d: "M8 1a7 7 0 1 1 0 14a7 7 0 1 1 0-14Z M8 3a5 5 0 1 0 0 10a5 5 0 1 0 0-10Z M8 5a3 3 0 1 1 0 6a3 3 0 1 1 0-6Z", rule: "evenodd" },
  sort: { d: "M1 1h2v14H1Z M5 8l5-5v3.5h5v3h-5V13Z" },
  play: { d: "M3 2.96 Q3 1 4.693 1.988 L13.307 7.012 Q15 8 13.307 8.988 L4.693 14.012 Q3 15 3 13.04 Z" },
  pause: {
    d:
      "M2 1.56 Q2 1 2.56 1 L5.44 1 Q6 1 6 1.56 L6 14.44 Q6 15 5.44 15 L2.56 15 Q2 15 2 14.44 Z " +
      "M10 1.56 Q10 1 10.56 1 L13.44 1 Q14 1 14 1.56 L14 14.44 Q14 15 13.44 15 L10.56 15 Q10 15 10 14.44 Z",
  },
};
