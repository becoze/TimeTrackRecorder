/**
 * The date picker's rules (V3.4 T53), kept out of `ui/DatePicker.vue` so they can be tested.
 * Rest shows the value as DD/MM/YYYY; open, the typed parts and the calendar edit one private
 * draft (ISO YYYY-MM-DD), live (Q14), which reaches the caller once, on confirm (Q4). The value is
 * ISO, or null where the caller allows empty; an empty picker opens at today and, closed
 * unchanged, stays empty (as T52 Q12).
 */

export type DateMode = "rest" | "open";
export type DateField = "day" | "month" | "year";

export type DateState = {
  mode: DateMode;
  /** The date being edited; the caller's value is untouched until confirm. */
  draft: string;
  /** The draft when the picker opened: an empty picker closed still there stays empty. */
  opened: string;
  /** The part being typed in. */
  field: DateField;
  /** The month the calendar shows, YYYY-MM-01. */
  view: string;
};

type Parts = { y: number; m: number; d: number };

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

export function partsOf(iso: string): Parts {
  const [y, m, d] = iso.split("-").map(Number);
  return { y, m, d };
}

function isoOf({ y, m, d }: Parts): string {
  return `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
}

/** Local date, as ISO. */
export function todayIso(now: Date = new Date()): string {
  return isoOf({ y: now.getFullYear(), m: now.getMonth() + 1, d: now.getDate() });
}

export function daysIn(y: number, m: number): number {
  return new Date(y, m, 0).getDate();
}

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A real date in ISO, or null. */
export function validIso(value: string | null): string | null {
  const m = value ? ISO.exec(value) : null;
  if (!m) return null;
  const p = { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
  if (p.m < 1 || p.m > 12 || p.d < 1 || p.d > daysIn(p.y, p.m)) return null;
  return value;
}

/** ISO → DD/MM/YYYY (Q3a). */
export function toDmy(iso: string): string {
  const { y, m, d } = partsOf(iso);
  return `${pad(d)}/${pad(m)}/${pad(y, 4)}`;
}

function monthOf(iso: string): string {
  return `${iso.slice(0, 7)}-01`;
}

function shiftDays(iso: string, days: number): string {
  const { y, m, d } = partsOf(iso);
  const dt = new Date(y, m - 1, d + days);
  return isoOf({ y: dt.getFullYear(), m: dt.getMonth() + 1, d: dt.getDate() });
}

/** Move a date by whole months, the day clamped to the new month (31 Jan + 1 → 28 / 29 Feb). */
export function addMonths(iso: string, months: number): string {
  const { y, m, d } = partsOf(iso);
  const index = y * 12 + (m - 1) + months;
  const ny = Math.floor(index / 12);
  const nm = (index % 12) + 1;
  return isoOf({ y: ny, m: nm, d: Math.min(d, daysIn(ny, nm)) });
}

export function restDate(value: string | null, today: string): DateState {
  const draft = validIso(value) ?? today;
  return { mode: "rest", draft, opened: draft, field: "day", view: monthOf(draft) };
}

/** The pen or a click on the text (Q14): open, typing in `field` (Q15b). */
export function openDate(value: string | null, today: string, field: DateField = "day"): DateState {
  return { ...restDate(value, today), mode: "open", field };
}

/** Confirm or cancel, back to Rest; `emit` only for a confirm that changed the value (Q4a). */
export function closeDate(
  state: DateState,
  how: "confirm" | "cancel",
  value: string | null,
  today: string,
): { state: DateState; emit?: string } {
  const keep = how === "cancel" || state.draft === value || (value == null && state.draft === state.opened);
  if (keep) return { state: restDate(value, today) };
  return { state: restDate(state.draft, today), emit: state.draft };
}

/** A day click (Q4a) or an arrow key (Q10a): the draft moves; the calendar follows its month. */
export function moveDraft(state: DateState, iso: string): DateState {
  return { ...state, draft: iso, view: monthOf(iso) };
}

/** ‹ › (Q4b): only the view moves. */
export function pageView(state: DateState, months: number): DateState {
  return { ...state, view: addMonths(state.view, months) };
}

/** Calendar keys (Q10a): a day, a week, a month, or the week's start / end (Monday first). */
export function keyDate(iso: string, key: string): string | null {
  const { y, m, d } = partsOf(iso);
  const weekday = (new Date(y, m - 1, d).getDay() + 6) % 7;
  const moves: Record<string, () => string> = {
    ArrowLeft: () => shiftDays(iso, -1),
    ArrowRight: () => shiftDays(iso, 1),
    ArrowUp: () => shiftDays(iso, -7),
    ArrowDown: () => shiftDays(iso, 7),
    PageUp: () => addMonths(iso, -1),
    PageDown: () => addMonths(iso, 1),
    Home: () => shiftDays(iso, -weekday),
    End: () => shiftDays(iso, 6 - weekday),
  };
  return moves[key]?.() ?? null;
}

const LIMITS: Record<DateField, { len: number; min: number }> = {
  day: { len: 2, min: 1 },
  month: { len: 2, min: 1 },
  year: { len: 4, min: 1 },
};

function maxOf(field: DateField, p: Parts): number {
  if (field === "day") return daysIn(p.y, p.m);
  return field === "month" ? 12 : 9999;
}

const KEY: Record<DateField, keyof Parts> = { day: "d", month: "m", year: "y" };

/** A part set on the draft; the day clamps to its month. */
function withPart(p: Parts, field: DateField, n: number): Parts {
  const next = { ...p, [KEY[field]]: n };
  return { ...next, d: Math.min(next.d, daysIn(next.y, next.m)) };
}

/**
 * Typing in a segment (Q3b): digits only, the segment's length kept; a part over its maximum (a
 * day past its month's last) clamps to it and reports `over`, for the shake. An empty or 0 part
 * leaves the draft as it was until it reads as a number.
 */
export function typeDatePart(
  draft: string,
  raw: string,
  field: DateField,
): { text: string; draft: string; over: boolean } {
  const { len, min } = LIMITS[field];
  const text = raw.replace(/\D/g, "").slice(-len);
  const p = partsOf(draft);
  const n = Number(text);
  if (text === "" || n < min) return { text, draft, over: false };
  const max = maxOf(field, p);
  if (n > max) return { text: String(max), draft: isoOf(withPart(p, field, max)), over: true };
  return { text, draft: isoOf(withPart(p, field, n)), over: false };
}

/** Day and month move on after two digits, or one no second digit can follow (Q3b). */
export function shouldAdvanceDate(text: string, field: DateField): boolean {
  if (field === "year") return false;
  const first = Number(text[0]);
  return text.length >= 2 || (text.length === 1 && first > (field === "day" ? 3 : 1));
}

/** ↑ / ↓ in Type (Q10a): one day (wrapping in its month), month (wrapping) or year; the day clamps. */
export function stepDatePart(draft: string, field: DateField, dir: 1 | -1): string {
  const p = partsOf(draft);
  if (field === "day") {
    const n = daysIn(p.y, p.m);
    return isoOf({ ...p, d: ((p.d - 1 + dir + n) % n) + 1 });
  }
  if (field === "month") return isoOf(withPart(p, "month", ((p.m - 1 + dir + 12) % 12) + 1));
  return isoOf(withPart(p, "year", Math.max(1, p.y + dir)));
}

export function partText(draft: string, field: DateField): string {
  const { y, m, d } = partsOf(draft);
  if (field === "day") return pad(d);
  return field === "month" ? pad(m) : pad(y, 4);
}

export type DayCell = {
  iso: string | null;
  day: number | null;
  /** The draft, or an end of the shaded range. */
  end: boolean;
  mid: boolean;
  tailL: boolean;
  tailR: boolean;
  capL: boolean;
  capR: boolean;
  today: boolean;
};

function blank(): DayCell {
  return { iso: null, day: null, end: false, mid: false, tailL: false, tailR: false, capL: false, capR: false, today: false };
}

function markRange(row: DayCell[], lo: string, hi: string) {
  const single = lo === hi;
  row.forEach((c, col) => {
    if (!c.iso) return;
    if (single) {
      c.end = c.iso === lo;
      return;
    }
    const prevIn = shiftDays(c.iso, -1) >= lo && shiftDays(c.iso, -1) <= hi;
    const nextIn = shiftDays(c.iso, 1) >= lo && shiftDays(c.iso, 1) <= hi;
    const inRange = c.iso >= lo && c.iso <= hi;
    c.end = c.iso === lo || c.iso === hi;
    c.mid = inRange && !c.end;
    if (c.iso === lo && nextIn) c.tailR = true;
    if (c.iso === hi && prevIn) c.tailL = true;
    if ((c.tailL || c.mid) && col === 0 && prevIn) c.capL = true;
    if ((c.tailR || c.mid) && col === 6 && nextIn) c.capR = true;
  });
}

/**
 * The calendar (Q8): always six Monday-first weeks of `view`'s month, days outside it blank. The
 * draft is an end; with `other` (the filter's other side, Q6) the days between are shaded, as
 * CalendarRange drew them. `today` marks its day (Q5).
 */
export function monthGrid(view: string, draft: string, today: string, other: string | null = null): DayCell[][] {
  const { y, m } = partsOf(view);
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7;
  const cells: DayCell[] = Array.from({ length: 42 }, (_, i) => {
    const d = i - lead + 1;
    if (d < 1 || d > daysIn(y, m)) return blank();
    const iso = isoOf({ y, m, d });
    return { ...blank(), iso, day: d, today: iso === today };
  });
  const lo = other && other < draft ? other : draft;
  const hi = other && other > draft ? other : draft;
  const rows: DayCell[][] = [];
  for (let i = 0; i < 42; i += 7) {
    const row = cells.slice(i, i + 7);
    markRange(row, lo, hi);
    rows.push(row);
  }
  return rows;
}

/** "Saturday, 7 November 2026", for screen readers (Q10b). */
export function spokenDate(iso: string): string {
  const { y, m, d } = partsOf(iso);
  return new Date(y, m - 1, d).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

/** "November 2026". */
export function monthLabel(view: string): string {
  const { y, m } = partsOf(view);
  return new Date(y, m - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
}

/**
 * A station's date text (V3.4 T59 Q3): "Tue 15 Sep" (the label style sets it in capitals). The
 * month is three letters, as the day rail's stamp has it (en-GB would write "Sept"; MF-68).
 */
export function dayLabel(iso: string): string {
  const { y, m, d } = partsOf(iso);
  const date = new Date(y, m - 1, d);
  const weekday = date.toLocaleDateString("en-GB", { weekday: "short" });
  const month = date.toLocaleDateString("en-US", { month: "short" });
  return `${weekday} ${d} ${month}`;
}

/** Whole days from `a` to `b` (both ISO dates): End's "+1 day" on a station (V3.4 T59 Q4). */
export function dayGap(a: string, b: string): number {
  const at = (iso: string) => {
    const { y, m, d } = partsOf(iso);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((at(b) - at(a)) / 86_400_000);
}
