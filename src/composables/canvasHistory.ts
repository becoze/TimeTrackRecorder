// The undo histories (V3.4 T63): one for Home (50 steps), one per group's sandbox (25), in memory for
// the session (Q7, Q7a). The stores record each write here as it lands; `useCanvasHistory` plays
// steps back. This module imports no store, so the stores can import it.
import { shallowReactive } from "vue";
import {
  closeBurst,
  emptyHistory,
  forget,
  record,
  type HistoryState,
} from "../lib/history/history";
import { mergeSteps, trimStep, type RowTable, type Step, type StepHint } from "../lib/history/step";
import { stepName, type StepName } from "../lib/history/stepName";

export interface HistoryItem {
  step: Step;
  /** Named when it happened (Q24). */
  name: StepName;
}

export const HOME_HISTORY = "home";

export function groupHistory(groupId: number): string {
  return `group:${groupId}`;
}

function capOf(key: string): number {
  return key === HOME_HISTORY ? 50 : 25;
}

const histories = shallowReactive(new Map<string, HistoryState<HistoryItem>>());
/** Writes being gathered into one step (`asOneStep`), per history. */
const gathering = new Map<string, { step: Step | null }>();
/** Steps recorded while an undo, redo or jump writes, kept until its cursor has moved (T63 CHK-2). */
const held = new Map<string, [Step, string | null][]>();
/** A tag's name for step names; the categories store is wired in by `useCanvasHistory`. */
let tagName: (id: number) => string = () => "tag";

export function setTagNamer(namer: (id: number) => string) {
  tagName = namer;
}

export function historyOf(key: string): HistoryState<HistoryItem> {
  return histories.get(key) ?? emptyHistory<HistoryItem>(capOf(key));
}

export function setHistory(key: string, h: HistoryState<HistoryItem>) {
  histories.set(key, h);
}

function named(step: Step): HistoryItem {
  return { step, name: stepName(step, tagName) };
}

function commit(key: string, raw: Step, mergeKey: string | null) {
  const waiting = held.get(key);
  if (waiting) {
    waiting.push([raw, mergeKey]);
    return;
  }
  const step = trimStep(raw);
  if (!step) return;
  setHistory(key, record(historyOf(key), named(step), mergeKey, (a, b) => named(mergeSteps(a.step, b.step))));
}

/** A store's write, as a step (or into the step being gathered). `mergeKey` makes it a burst (Q5). */
export function recordStep(key: string, step: Step, mergeKey: string | null = null) {
  const open = gathering.get(key);
  if (open) {
    open.step = open.step ? mergeSteps(open.step, step) : step;
    return;
  }
  commit(key, step, mergeKey);
}

/** Every write `run` makes to this history is one step (a gesture that writes twice), with `hint`. */
export async function asOneStep<T>(key: string, hint: StepHint | null, run: () => Promise<T>): Promise<T> {
  if (gathering.has(key)) return run();
  const open: { step: Step | null } = { step: null };
  gathering.set(key, open);
  try {
    return await run();
  } finally {
    gathering.delete(key);
    if (open.step) commit(key, { ...open.step, hint: hint ?? open.step.hint }, null);
  }
}

/** An undo, redo or jump starts writing: steps recorded meanwhile wait (`releaseSteps`). */
export function holdSteps(key: string) {
  if (!held.has(key)) held.set(key, []);
}

/** Its cursor has moved: the steps that waited go in, in order, after it. */
export function releaseSteps(key: string) {
  const waiting = held.get(key) ?? [];
  held.delete(key);
  for (const [step, mergeKey] of waiting) commit(key, step, mergeKey);
}

/** Ends the open burst: the next step with the same key is a new step (a field lost focus). */
export function closeHistoryBurst(key: string) {
  const h = histories.get(key);
  if (h) setHistory(key, closeBurst(h));
}

/** A row silently discarded (an empty new "untitled", Q3): its draw step goes. */
export function forgetDraw(key: string, table: RowTable, id: number) {
  const h = histories.get(key);
  if (!h) return;
  setHistory(
    key,
    forget(h, (item) => item.step.rows.length === 1 && item.step.rows[0].table === table && item.step.rows[0].id === id && item.step.rows[0].before == null),
  );
}

/** A position session that failed or moved nothing (V3.4 T68 Q8, Q9): its live entry goes. */
export function forgetBurst(key: string, mergeKey: string) {
  const h = histories.get(key);
  if (h) setHistory(key, forget(h, (_item, entry) => entry.mergeKey === mergeKey));
}

/** A previous move failed. Keep the later entry's place and name it from its corrected start. */
export function reviseBurst(key: string, mergeKey: string, step: Step) {
  const h = histories.get(key);
  if (!h) return;
  const net = trimStep(step);
  if (!net) return forgetBurst(key, mergeKey);
  const entries = h.entries.map((e) => e.mergeKey === mergeKey ? { ...e, value: named(net) } : e);
  setHistory(key, { ...h, entries });
}

/** A history no longer valid: its group deleted, or everything after an import (Q7). */
export function clearHistory(key: string) {
  histories.delete(key);
}

export function clearAllHistories() {
  histories.clear();
}
