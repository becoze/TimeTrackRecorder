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
// (TTR-Design/V3/tracks/V3.4-polish/scratch/demos/canvas-line/sort-glyphs.html), S2 picked 2026-12-05,
// now Straight pack's; the other styles' from T67's sheet (sort-curve.html), picked 2026-12-05.
//
// Two named sets (V3.4 T66 Q30–Q32, contract CP-34): `app` for the app's surfaces, by the rule above;
// `canvas` for the station menus on the canvas, every glyph an object of similar mass (about 45–70 px²
// of ink in a 12–14px shape). A glyph sits in the set of the surface it is on; one meaning may have a
// glyph in each (`grip`). The canvas set's weights: V3.4 T66's sheet (TTR-Design/V3/tracks/V3.4-polish/
// scratch/demos/canvas-line/canvas-glyphs.html, Q36–Q40 picked 2026-12-05). More sets the same way.
// The canvas trash: V3.4 T70's sheet (scratch/demos/canvas-line/trash-glyphs.html), T1 · Slotted picked
// 2026-12-06; its lid and body edges are in lib/motion/deleteMotion.ts (TRASH_GEOMETRY.canvas).

export type Glyph = {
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
/** The station menus' trash (V3.4 T70 Q16): the app's trimmed to the canvas set's weight, 68 px². */
const CANVAS_TRASH_LID = "M6.5 1.5h3v1.5h-3Z M3 3h10v1.5H3Z";
const CANVAS_TRASH_BODY = "M4 6.5h8l-.5 7.5h-7Z M7 8.5h2v4H7Z";

const APP = {
  pointer: { d: "M1 0 4 15 7 10 11 16 14 14 9 8 15 7Z" },
  copy: {
    rule: "evenodd",
    d: "M3 1H10V3H3V10H1V3Q1 1 3 1Z M7 5H13Q15 5 15 7V13Q15 15 13 15H7Q5 15 5 13V7Q5 5 7 5ZM7 7V13H13V7Z",
  },
  timer: {
    rule: "evenodd",
    d: "M6 0h4v2H6zM8 3a6.5 6.5 0 1 1 0 13A6.5 6.5 0 0 1 8 3Zm0 2a4.5 4.5 0 1 0 0 9 4.5 4.5 0 1 0 0-9ZM7 6h2v4H7z",
  },
  chevron: { d: "M2.293 5.707 3.707 4.293 8 8.586 12.293 4.293 13.707 5.707 8 11.414Z" },
  close: {
    d: "M3.707 2.293 13.707 12.293 12.293 13.707 2.293 3.707Z M12.293 2.293 13.707 3.707 3.707 13.707 2.293 12.293Z",
  },
  plus: { d: "M7 3h2v4h4v2H9v4H7V9H3V7h4Z" },
  // Approved clock controls, V3.4 scratch/demos/clock-pack/source/icons.svg.
  plan: {
    rule: "evenodd",
    d: "M1 4a2 2 0 0 1 2-2h1V1a1 1 0 0 1 2 0v1h4V1a1 1 0 0 1 2 0v1h1a2 2 0 0 1 2 2v1H1z M1 6h14v7.5a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2zM7 7.75v2H5a.95.95 0 0 0 0 1.9h2v2a1 1 0 0 0 2 0v-2h2a.95.95 0 0 0 0-1.9H9v-2a1 1 0 0 0-2 0Z",
  },
  palette: {
    rule: "evenodd",
    d: "M8.2.5C3.8.5.4 3.8.4 8.1c0 4.1 3.4 7.4 7.6 7.4 1.5 0 2.25-1 1.76-2.3l-.44-1.1c-.35-.94.22-1.76 1.36-1.76h1.7c2.15 0 3.3-1.32 3.3-3.38C15.68 3.31 12.48.5 8.2.5ZM4.7 9a1.27 1.27 0 1 1-2.54 0A1.27 1.27 0 1 1 4.7 9Zm1.58-4a1.27 1.27 0 1 1-2.54 0 1.27 1.27 0 1 1 2.54 0Zm3.99-1.15a1.27 1.27 0 1 1-2.54 0 1.27 1.27 0 1 1 2.54 0Zm3.19 2.94a1.27 1.27 0 1 1-2.54 0 1.27 1.27 0 1 1 2.54 0Z",
  },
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
  // The Sort and Curve styles (V3.4 T67 Q29, Q40; sheet scratch/demos/canvas-line/sort-curve.html):
  // every one the wall on the left and its own shape on the right.
  "straight-pack": { d: "M1 1h2v14H1Z M5 8l5-5v3.5h5v3h-5V13Z" },
  "keep-dodge": { d: "M2 1h2v14H2Z M7 1h2v5h4v9h-2V8H7Z" },
  "compact-metro": { d: "M1 1h2v14H1Z M5 1h2v3.5H5Z M15 3H13V5.2L5 9.8V15H7V10.96L15 6.36Z" },
  "turns-pay": { d: "M1 1h2v14H1Z M5 1H7V5.2L15 9.8V15H13V10.96L5 6.36Z" },
  "trunks-branches": { d: "M2 1h3v14H2Z M3 1H5V5.2L13 9.8V15H11V10.96L3 6.36Z" },
} satisfies Record<string, Glyph>;

const CANVAS = {
  up: { d: "M8 3L14 11H2Z" },
  down: { d: "M8 13L2 5H14Z" },
  now: { d: "M1 7h14v2H1Z M8 4a4 4 0 1 1 0 8a4 4 0 1 1 0-8Z" },
  focus: { d: "M8 1a7 7 0 1 1 0 14A7 7 0 1 1 8 1Zm0 2a5 5 0 1 0 0 10A5 5 0 1 0 8 3Zm0 2.5a2.5 2.5 0 1 1 0 5a2.5 2.5 0 1 1 0-5Z" },
  play: { d: "M4 3.4 Q4 2 5.2 2.7 L12.6 7.3 Q13.8 8 12.6 8.7 L5.2 13.3 Q4 14 4 12.6 Z" },
  pause: {
    d:
      "M3 3 Q3 2.5 3.5 2.5 L5.5 2.5 Q6 2.5 6 3 L6 13 Q6 13.5 5.5 13.5 L3.5 13.5 Q3 13.5 3 13 Z " +
      "M10 3 Q10 2.5 10.5 2.5 L12.5 2.5 Q13 2.5 13 3 L13 13 Q13 13.5 12.5 13.5 L10.5 13.5 Q10 13.5 10 13 Z",
  },
  "spread-up": { d: "M8 1L13 7H3Z M8 9.5a3 3 0 1 1 0 6a3 3 0 1 1 0-6Z" },
  "spread-down": { d: "M8 15L3 9H13Z M8 0.5a3 3 0 1 1 0 6a3 3 0 1 1 0-6Z" },
  junction: {
    d: "M8 2a6 6 0 1 1 0 12a6 6 0 1 1 0-12Z M8 3.5a4.5 4.5 0 1 0 0 9a4.5 4.5 0 1 0 0-9Z M8 5.5a2.5 2.5 0 1 1 0 5a2.5 2.5 0 1 1 0-5Z",
    rule: "evenodd",
  },
  grip: { d: "M4.5 2h3v3h-3Z M8.5 2h3v3h-3Z M4.5 6.5h3v3h-3Z M8.5 6.5h3v3h-3Z M4.5 11h3v3h-3Z M8.5 11h3v3h-3Z" },
  straighten: { d: "M3 1h2v14H3Z M14 3v10l-7-5Z" },
  // Auto turn (V3.4 T67 Q9, Q41): the S-bend between two station discs, with its spark.
  "auto-turn": {
    d: "M3 1H5V5.2L13 9.8V15H11V10.96L3 6.36Z M4 0.5a2.5 2.5 0 1 1 0 5a2.5 2.5 0 1 1 0-5Z M12 10.5a2.5 2.5 0 1 1 0 5a2.5 2.5 0 1 1 0-5Z M13 0.5l2 2-2 2-2-2Z",
  },
  trash: {
    d: `${CANVAS_TRASH_LID} ${CANVAS_TRASH_BODY}`,
    rule: "evenodd",
    parts: [
      { name: "lid", d: CANVAS_TRASH_LID },
      { name: "body", d: CANVAS_TRASH_BODY, rule: "evenodd" },
    ],
  },
} satisfies Record<string, Glyph>;

/** The sets by name; `<Icon set>` picks one, `app` by default. */
export const ICON_SETS = { app: APP, canvas: CANVAS };
export type IconSetName = keyof typeof ICON_SETS;
/** A glyph's name in a set (the app's by default). */
export type IconName<S extends IconSetName = "app"> = keyof (typeof ICON_SETS)[S] & string;
