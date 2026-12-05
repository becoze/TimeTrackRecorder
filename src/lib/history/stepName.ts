// A step's name in the history panel and the tooltips (V3.4 T63 Q13, Q24): a verb and the object
// it acted on, as it was when the step happened. An activity shows as its mark and topic; anything
// else as its text name; a step with no object (Ungroup) by its verb alone.
import type { ActivityObject, GroupTemplateMember } from "../models/types";
import { aoKind, type AoKind } from "../timeline/aoInterval";
import { isDoingEnd } from "../timeline/doing";
import { changedFields, type RowChange, type Step } from "./step";
import { styleStepName } from "../timeline/canvasStyles";

export interface AoRef {
  kind: AoKind;
  colour: string | null;
  topic: string;
}

export type NamePart = string | { ao: AoRef };
export type StepName = NamePart[];

type AnyRow = ActivityObject | GroupTemplateMember;

function kindOf(row: AnyRow): AoKind {
  if (!("offset_min" in row)) return aoKind(row.start_at, row.end_at);
  return row.duration_min === 0 ? "dot" : "line";
}

function aoRef(row: AnyRow): AoRef {
  return { kind: kindOf(row), colour: row.colour, topic: row.topic };
}

/** The name as plain text (tooltips, screen readers): an activity by its topic in quotes. */
export function nameText(name: StepName): string {
  return name.map((p) => (typeof p === "string" ? p : `"${p.ao.topic}"`)).join("");
}

/** `+15 min`, `−1 h 5 min`, `+1 d 2 h` (T63 Q24). */
export function formatAmount(minutes: number): string {
  const sign = minutes < 0 ? "−" : "+";
  let left = Math.round(Math.abs(minutes));
  const d = Math.floor(left / 1440);
  left -= d * 1440;
  const h = Math.floor(left / 60);
  const m = left - h * 60;
  const parts = [d ? `${d} d` : "", h ? `${h} h` : "", m || (!d && !h) ? `${m} min` : ""].filter(Boolean);
  return `${sign}${parts.join(" ")}`;
}

/** Start and end of a row in minutes (an open Doing end has none). */
function span(row: AnyRow): { start: number; end: number | null } {
  if ("offset_min" in row) return { start: row.offset_min, end: row.offset_min + row.duration_min };
  return { start: Date.parse(row.start_at) / 60_000, end: isDoingEnd(row.end_at) ? null : Date.parse(row.end_at) / 60_000 };
}

function isDot(row: AnyRow): boolean {
  return aoRef(row).kind === "dot";
}

const TIME_FIELDS = new Set(["start_at", "end_at", "offset_min", "duration_min"]);
const COLUMN_FIELDS = new Set(["start_col", "end_col", "turn_min", "start_slot", "end_slot"]);

function timeName(before: AnyRow, after: AnyRow, ao: { ao: AoRef }): StepName {
  if (isDot(before) !== isDot(after)) return [isDot(after) ? "To Dot for " : "To Line for ", ao];
  const a = span(before);
  const b = span(after);
  const ds = b.start - a.start;
  const de = a.end == null || b.end == null ? null : b.end - a.end;
  if (de != null && ds !== 0 && ds === de) return [`Move ${formatAmount(ds)} for `, ao];
  if (ds !== 0 && de === 0) return [`Start ${formatAmount(ds)} for `, ao];
  if (ds === 0 && de != null && de !== 0) return [`End ${formatAmount(de)} for `, ao];
  return ["Time for ", ao];
}

function tagName(before: number[], after: number[], tag: (id: number) => string): string {
  const added = after.filter((id) => !before.includes(id));
  const removed = before.filter((id) => !after.includes(id));
  if (added.length === 1 && removed.length === 0) return `+ tag ${tag(added[0])} for `;
  if (removed.length === 1 && added.length === 0) return `− tag ${tag(removed[0])} for `;
  const counts = [added.length ? "+" + added.length : "", removed.length ? "−" + removed.length : ""];
  return counts.filter(Boolean).join(" ") + " tags for ";
}

/** One field (or one kind of field) changed on a live row. */
function editName(before: AnyRow, after: AnyRow, fields: string[], tag: (id: number) => string): StepName {
  const ao = { ao: aoRef(after) };
  if (fields.some((f) => TIME_FIELDS.has(f))) return timeName(before, after, ao);
  if (fields.every((f) => COLUMN_FIELDS.has(f))) return ["Column for ", ao];
  if (fields.length > 1) return ["Edit for ", ao];
  switch (fields[0]) {
    case "topic":
      return [`Rename to "${after.topic}" for `, { ao: aoRef(before) }]; // by the name it had
    case "note":
      return ["Note for ", ao];
    case "colour":
      return ["Colour for ", ao];
    default:
      return [tagName(before.category_ids, after.category_ids, tag), ao];
  }
}

function oneRowName(c: RowChange, step: Step, tag: (id: number) => string): StepName {
  const hint = step.hint;
  if (c.before == null) return c.after ? ["New for ", { ao: aoRef(c.after) }] : [];
  if (c.after == null) return ["Delete ", { ao: aoRef(c.before) }];
  if (hint?.verb === "join") return ["Join ", { ao: aoRef(c.after) }, " to ", { ao: aoRef(hint.partner) }];
  if (hint?.verb === "template") return [`Template ${hint.name} for `, { ao: aoRef(c.after) }];
  if (hint?.verb === "blank") return ["Blank for ", { ao: aoRef(c.after) }];
  if (hint?.verb === "straighten") return ["Straighten for ", { ao: aoRef(c.after) }];
  if (hint?.verb === "autoTurn") return ["Auto turn for ", { ao: aoRef(c.after) }];
  return editName(c.before, c.after, changedFields(c.table, c.before, c.after), tag);
}

function planName(step: Step): StepName | null {
  const p = step.plans[0];
  if (!p) return null;
  const deleted = step.rows.filter((c) => c.after == null);
  if (p.before == null && p.after) return [`Insert plan ${p.after.name}`];
  if (p.before && p.after == null) {
    if (deleted.length === 1 && deleted[0].before) return ["Delete ", { ao: aoRef(deleted[0].before) }];
    return deleted.length > 0 ? [`Delete plan ${p.before.name} (${deleted.length})`] : ["Ungroup"];
  }
  if (p.before && p.after) {
    const ms = Date.parse(p.after.origin_at) - Date.parse(p.before.origin_at);
    return [`Plan ${p.after.name} ${formatAmount(ms / 60_000)}`];
  }
  return null;
}

/**
 * A junction moved as a whole (V3.4 T65 Q42, Q63): "Junction [AO] / [AO] +3 min", the selected row
 * first, by how far its station there moved; "… column" when only columns changed; "(+1)" for each
 * activity past two.
 */
function junctionName(step: Step, ownerId: number, station: "start" | "end" | "dot"): StepName {
  const live = step.rows.filter((c) => c.before && c.after);
  const owner = live.find((c) => c.id === ownerId) ?? live[0];
  const other = live.find((c) => c !== owner);
  if (!owner?.before || !owner.after || !other?.after) return [`Edit (${step.rows.length})`];
  const a = span(owner.before);
  const b = span(owner.after);
  const moved = station === "end" && a.end != null && b.end != null ? b.end - a.end : b.start - a.start;
  const extra = live.length > 2 ? ` (+${live.length - 2})` : "";
  const amount = moved === 0 ? " column" : ` ${formatAmount(moved)}`;
  return ["Junction ", { ao: aoRef(owner.after) }, " / ", { ao: aoRef(other.after) }, amount + extra];
}

/** The name of a step, from its changes and the caller's hint (T63 Q24). */
export function stepName(step: Step, tag: (id: number) => string): StepName {
  const fromPlan = planName(step);
  if (fromPlan) return fromPlan;
  if (step.hint?.verb === "junction") return junctionName(step, step.hint.ownerId, step.hint.station);
  if (step.hint?.verb === "style") return [styleStepName(step.hint.id, step.hint.count)];
  if (step.hint?.verb === "pomodoro") return [`Add Pomodoro (${step.rows.length})`];
  if (step.hint?.verb === "import") return [`Import ${step.hint.name}`];
  if (step.rows.length === 1) return oneRowName(step.rows[0], step, tag);
  if (step.rows.every((c) => c.before == null)) return [`New (${step.rows.length})`];
  if (step.rows.every((c) => c.after == null)) return [`Delete (${step.rows.length})`];
  return [`Edit (${step.rows.length})`];
}
