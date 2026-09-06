/** Month spiral layout helpers (T11 Part 1–2 — MonthBrowse / DayBrowse). */

import {
  addDays,
  daysBetween,
  formatLocalDate,
  parseLocalDate,
} from "./timeMath";

/** Absolute month index: year * 12 + month (0–11). */
export function monthIndexFromIso(iso: string): number {
  const d = parseLocalDate(iso);
  return d.getFullYear() * 12 + d.getMonth();
}

/** First day of the month for a month index → YYYY-MM-DD. */
export function isoFromMonthIndex(monthIndex: number): string {
  const { year, month } = monthIndexParts(monthIndex);
  return formatLocalDate(new Date(year, month, 1));
}

export function monthIndexParts(monthIndex: number): {
  year: number;
  month: number; // 0–11
} {
  const mi = Math.floor(monthIndex);
  const year = Math.floor(mi / 12);
  const month = mi - year * 12;
  return { year, month };
}

export interface SpiralCardStyle {
  x: number;
  y: number;
  z: number;
  scale: number;
  opacity: number;
  zIndex: number;
  /** Degrees — mild face turn (demo ~0.35×θ). */
  rotateY: number;
  /** Optional CSS color (DayBrowse numerals match DayRail tiers). */
  color?: string;
}

/** DayRail-matched numeral color by |relative| (focus / near / mid+far). */
export function dayNumColor(relative: number): string {
  const a = Math.abs(relative);
  if (a < 0.5) return "var(--day-rail-num-focus)";
  if (a < 1.5) return "var(--day-rail-num)";
  return "var(--day-rail-num-muted)";
}

/** Expand fade × far-tier dim (DayRail `.is-far` uses opacity 0.55). */
export function dayNumOpacity(relative: number, expandT: number): number {
  const expand = Math.min(1, Math.max(0, expandT) * 1.15);
  const far = Math.abs(relative) >= 2.5 ? 0.55 : 1;
  return expand * far;
}

/** Visible months above/below focus (total span = 2×radius). */
export const SPIRAL_RADIUS = 5;

/**
 * Helix metrics sized so outermost cards sit near ~10% / ~90% of picker height
 * (≈10% gap top and bottom).
 */
export function spiralMetrics(pickerHeightPx: number): {
  slotY: number;
  helixR: number;
} {
  const h = Math.max(320, pickerHeightPx);
  // 80% of height across ±RADIUS steps (±5 → 10 intervals)
  const slotY = (h * 0.8) / (2 * SPIRAL_RADIUS);
  const helixR = Math.min(160, Math.max(100, h * 0.145));
  return { slotY, helixR };
}

/** @deprecated Prefer spiralMetrics(h).slotY — kept for drag defaults before measure. */
export const SPIRAL_SLOT_Y = 72;
export const SPIRAL_HELIX_R = 130;
/** Radians per month along the turn (~12 months / full circle). */
export const SPIRAL_RAD_PER_MONTH = Math.PI / 6;

/**
 * Map card relative offset to 3D helix pose.
 * Focus (|relative|&lt;0.5) gets a +z boost so it never clips under neighbours.
 */
export function spiralCardStyle(
  relative: number,
  metrics?: { slotY: number; helixR: number },
): SpiralCardStyle {
  const slotY = metrics?.slotY ?? SPIRAL_SLOT_Y;
  const helixR = metrics?.helixR ?? SPIRAL_HELIX_R;
  const abs = Math.abs(relative);
  const theta = relative * SPIRAL_RAD_PER_MONTH;
  const x = -Math.sin(theta) * helixR;
  let z = Math.cos(theta) * helixR - helixR;
  // Pull focused card clearly in front of overlapping neighbours (fixes clip-through)
  if (abs < 0.5) z += Math.max(56, helixR * 0.45);
  const y = relative * slotY;
  const depth = Math.max(0, 1 + z / (helixR * 2.2));
  const scale =
    Math.max(0.68, 0.72 + depth * 0.28) * Math.max(0.75, 1 - abs * 0.04);
  const opacity = Math.max(0.2, 1 - abs * 0.14);
  // CSS z-index: focus always wins (preserve-3d still uses transform z for depth)
  const zIndex = abs < 0.5 ? 1000 : Math.round(200 + z - abs * 20);
  const rotateY = ((-theta * 180) / Math.PI) * 0.35;
  return { x, y, z, scale, opacity, zIndex, rotateY };
}

export interface SpiralMonthCard {
  monthIndex: number;
  relative: number;
  year: number;
  month: number; // 0–11
  mm: string;
  name: string;
  style: SpiralCardStyle;
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export function visibleSpiralCards(
  progress: number,
  radius = SPIRAL_RADIUS,
  metrics?: { slotY: number; helixR: number },
): SpiralMonthCard[] {
  const centre = Math.round(progress);
  const out: SpiralMonthCard[] = [];
  for (let i = centre - radius; i <= centre + radius; i++) {
    const { year, month } = monthIndexParts(i);
    const relative = i - progress;
    out.push({
      monthIndex: i,
      relative,
      year,
      month,
      mm: String(month + 1).padStart(2, "0"),
      name: MONTH_NAMES[month],
      style: spiralCardStyle(relative, metrics),
    });
  }
  // Back cards first; focus (high zIndex) paints last
  out.sort((a, b) => a.style.zIndex - b.style.zIndex);
  return out;
}

/** Divider month-index position between Dec (Y) and Jan (Y+1): Y*12 + 11.5 */
export function yearDividerIndex(afterYear: number): number {
  return afterYear * 12 + 11.5;
}

export interface YearLabelLayout {
  year: number;
  /** CSS top as % of picker height (0–100), transform translateY(-50%). */
  topPercent: number;
  visible: boolean;
}

export interface YearChromeLayout {
  labels: YearLabelLayout[];
  /** Divider top % for each Dec↔Jan boundary near the view. */
  dividers: { afterYear: number; topPercent: number }[];
}

/**
 * Year labels + dividers for the current spiral progress.
 * Band / gap / centre-as-possible rules from month-spiral-calendar Part 1
 * (BetweenYear2: keep gap between year glyph and divider; labels must not cross).
 *
 * `topPercent` is the **centre** of the year glyph (CSS translateY(-50%)).
 * Gap is measured from the **glyph edge** facing the divider, not from the centre —
 * rotated “2025” text is tall, so centre-only gaps cause overlap.
 */
export function yearChromeLayout(
  progress: number,
  pickerHeightPx: number,
  opts?: { gapPx?: number; slotPx?: number; glyphHalfPx?: number },
): YearChromeLayout {
  // Clear air between glyph edge and divider (BetweenYear2 blue “Keep some gap”)
  const gapPx = opts?.gapPx ?? 36;
  const slotPx = opts?.slotPx ?? SPIRAL_SLOT_Y;
  // Half-extent of rotated year text along Y (≈ half of “2025” width at large type)
  const glyphHalf = opts?.glyphHalfPx ?? 64;
  const clear = gapPx + glyphHalf;
  const h = Math.max(1, pickerHeightPx);
  const centreY = h / 2;

  const focus = Math.floor(progress);
  const { year: focusYear } = monthIndexParts(focus);

  const yearsNeeded = new Set<number>();
  for (let i = focus - SPIRAL_RADIUS - 1; i <= focus + SPIRAL_RADIUS + 1; i++) {
    yearsNeeded.add(monthIndexParts(i).year);
  }
  const years = [...yearsNeeded].sort((a, b) => a - b);

  const dividers: { afterYear: number; topPercent: number }[] = [];
  for (const y of years) {
    const di = yearDividerIndex(y);
    if (Math.abs(di - progress) < SPIRAL_RADIUS + 1.5) {
      const topPx = centreY + (di - progress) * slotPx;
      dividers.push({
        afterYear: y,
        topPercent: (topPx / h) * 100,
      });
    }
  }

  function dividerYForBoundary(afterYear: number): number {
    const di = yearDividerIndex(afterYear);
    return centreY + (di - progress) * slotPx;
  }

  const labels: YearLabelLayout[] = years.map((year) => {
    // Band between end of previous year and end of this year
    const bandTopDiv = dividerYForBoundary(year - 1);
    const bandBottomDiv = dividerYForBoundary(year);

    // Allowed centre Y: glyph must stay clear of both dividers
    let lo = -glyphHalf;
    let hi = h + glyphHalf;
    lo = Math.max(lo, bandTopDiv + clear);
    hi = Math.min(hi, bandBottomDiv - clear);

    let cy: number;
    if (lo <= hi) {
      // Centre-as-possible within the safe band
      cy = Math.min(hi, Math.max(lo, centreY));
    } else {
      // Band too tight (divider near focus): pin to the nearer safe side of
      // each constraint instead of collapsing both labels onto the divider.
      // Prefer the side toward viewport centre when possible.
      const above = bandBottomDiv - clear;
      const below = bandTopDiv + clear;
      // For a collapsed year band, sit on the edge closer to centreY
      cy = Math.abs(above - centreY) <= Math.abs(below - centreY) ? above : below;
    }

    const visible = cy >= -glyphHalf && cy <= h + glyphHalf;
    return {
      year,
      topPercent: (cy / h) * 100,
      visible,
    };
  });

  // Resolve any remaining pairwise overlap (same divider push both inward)
  const sorted = [...labels].sort((a, b) => a.year - b.year);
  const minCentreGap = 2 * clear;
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    const ay = (a.topPercent / 100) * h;
    const by = (b.topPercent / 100) * h;
    if (by - ay >= minCentreGap) continue;
    // Shared boundary is end of year a (= start of year b)
    const divY = dividerYForBoundary(a.year);
    a.topPercent = ((divY - clear) / h) * 100;
    b.topPercent = ((divY + clear) / h) * 100;
    a.visible = true;
    b.visible = true;
  }

  const focusLabel = labels.find((l) => l.year === focusYear);
  if (focusLabel) focusLabel.visible = true;

  return {
    labels: labels.filter((l) => l.visible),
    dividers,
  };
}

/**
 * Project pointer delta onto spiral tangent.
 * up-right → +progress (forward); down-left → −progress (past).
 */
export function spiralDragDelta(
  dx: number,
  dy: number,
  pxPerMonth = SPIRAL_SLOT_Y,
): number {
  // (dx - dy): right/up increase progress
  return (dx - dy) / pxPerMonth;
}

/** Wheel: browser deltaY &gt; 0 = scroll down → past (decrease). */
export function spiralWheelDelta(
  deltaY: number,
  pxPerMonth = SPIRAL_SLOT_Y,
): number {
  return -deltaY / pxPerMonth;
}

// ─── Part 2 DayBrowse ───────────────────────────────────────────────

/** Local epoch for continuous absolute day indices (cross-month safe). */
export const DAY_EPOCH_ISO = "1970-01-01";

/** Half-window → 7 visible day numerals (±3). */
export const DAY_RADIUS = 3;

export function dayIndexFromIso(iso: string): number {
  return daysBetween(DAY_EPOCH_ISO, iso);
}

export function isoFromDayIndex(dayIndex: number): string {
  return addDays(DAY_EPOCH_ISO, Math.round(dayIndex));
}

/** Smaller helix metrics for day numerals (~0.55× month pitch, ~0.5× radius). */
export function daySpiralMetrics(monthMetrics: {
  slotY: number;
  helixR: number;
}): { slotY: number; helixR: number } {
  return {
    slotY: monthMetrics.slotY * 0.55,
    helixR: monthMetrics.helixR * 0.48,
  };
}

/** Half-height of the month card (matches `.msp__card` height 78). */
export const MONTH_CARD_HALF_PX = 39;

/** Vertical span inserted under focused month when DayBrowse is fully open. */
export function dayWindowSpanPx(dayMetrics: { slotY: number }): number {
  // Full ±DAY_RADIUS span + clear air under month card + pad before next month
  return (
    2 * DAY_RADIUS * dayMetrics.slotY + MONTH_CARD_HALF_PX + 36
  );
}

/**
 * Extra Y for month cards after the focused month while the day window expands
 * (pushes Aug+ down so days can sit between focus and next month).
 */
export function monthExpandPushY(
  monthIndex: number,
  focusedMonthIndex: number,
  expandT: number,
  spanPx: number,
): number {
  if (expandT <= 0 || monthIndex <= focusedMonthIndex) return 0;
  return expandT * spanPx;
}

/**
 * Screen-fixed Y origin for the day helix focus (relative≈0).
 * Clears the focused month card so the ±DAY_RADIUS window sits in the gap.
 */
export function dayHelixOriginY(
  expandT: number,
  daySlotY: number,
): number {
  const clear = 14;
  // Top day (rel −3) ≈ origin − 3·slotY must sit below month card bottom
  const origin = MONTH_CARD_HALF_PX + clear + DAY_RADIUS * daySlotY;
  return expandT * origin;
}

export interface SpiralDayCard {
  dayIndex: number;
  relative: number;
  iso: string;
  dayOfMonth: number;
  monthIndex: number;
  /** Zero-padded day-of-month label (01–31). */
  label: string;
  style: SpiralCardStyle;
}

/**
 * ≤7 day numerals around `dayProgress` (absolute day index).
 * Pose uses the same helix as months at day metrics; Y shifted by `originY`.
 */
export function visibleDayCards(
  dayProgress: number,
  radius = DAY_RADIUS,
  metrics?: { slotY: number; helixR: number },
  opts?: { expandT?: number; originY?: number },
): SpiralDayCard[] {
  const expandT = opts?.expandT ?? 1;
  const originY = opts?.originY ?? 0;
  if (expandT < 0.02) return [];

  const centre = Math.round(dayProgress);
  const out: SpiralDayCard[] = [];
  for (let i = centre - radius; i <= centre + radius; i++) {
    const iso = isoFromDayIndex(i);
    const d = parseLocalDate(iso);
    const relative = i - dayProgress;
    const pose = spiralCardStyle(relative, metrics);
    // Grayness via DayRail color tiers (not helix opacity); expand fades in.
    const opacity = dayNumOpacity(relative, expandT);
    const scale = pose.scale * (0.82 + 0.18 * expandT);
    out.push({
      dayIndex: i,
      relative,
      iso,
      dayOfMonth: d.getDate(),
      monthIndex: monthIndexFromIso(iso),
      label: String(d.getDate()).padStart(2, "0"),
      style: {
        ...pose,
        y: pose.y + originY,
        opacity,
        scale,
        color: dayNumColor(relative),
        // Days paint above the focus month so they are not clipped by its border
        zIndex:
          Math.abs(relative) < 0.5
            ? 1100
            : Math.round(1050 + pose.z),
      },
    });
  }
  out.sort((a, b) => a.style.zIndex - b.style.zIndex);
  return out;
}

/** Seed day index when entering DayBrowse from a focused month card. */
export function seedDayIndexForMonth(
  focusedMonthIndex: number,
  anchorIso: string,
): number {
  if (monthIndexFromIso(anchorIso) === focusedMonthIndex) {
    return dayIndexFromIso(anchorIso);
  }
  return dayIndexFromIso(isoFromMonthIndex(focusedMonthIndex));
}
