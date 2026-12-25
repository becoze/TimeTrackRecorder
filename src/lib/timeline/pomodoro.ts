import type { Category, Template } from "../models/types";
import { COLOUR_CYCLE } from "./colourCycle";
import { GROUP_MAX_ABS_MIN } from "./group";
import { buildPomodoroRows, pomodoroFits } from "./planMath";

function interval(topic: string, colour: string, minutes: number) {
  return { topic, colour, minutes, manual: false, fallback: false, source: "", tags: [] as string[], note: null as string | null };
}

function defaults() {
  return {
    focus: interval("Focus", COLOUR_CYCLE[13], 25),
    pause: interval("Break", COLOUR_CYCLE[7], 5),
    long: interval("Long Break", COLOUR_CYCLE[7], 15),
    cycles: 4, lastBreak: false, longEnabled: false, every: 4,
  };
}

export type Setup = ReturnType<typeof defaults>;
export const intervals = ["focus", "pause", "long"] as const;
export type Interval = typeof intervals[number];

export function chooseTemplate(part: Setup[Interval], template: Template | undefined, tags: Category[]) {
  part.fallback = false;
  part.source = template?.uuid ?? "";
  if (!template) return;
  part.topic = template.topic;
  part.colour = template.colour;
  part.note = template.note;
  part.tags = template.category_ids.flatMap(id => tags.find(t => t.id === id)?.uuid ?? []);
  if (!part.manual && template.duration_min) part.minutes = template.duration_min;
}

export function restoreSetup(raw: string, templates: Template[], tags: Category[]): Setup {
  if (!raw) return defaults();
  try {
    const setup: Setup = JSON.parse(raw);
    for (const key of intervals) {
      const part = setup[key];
      if (typeof part.topic !== "string" || !Array.isArray(part.tags)) return defaults();
      if (part.source) {
        const latest = templates.find(t => t.uuid === part.source);
        chooseTemplate(part, latest, tags);
        part.fallback = !latest;
      }
    }
    return setup;
  } catch { return defaults(); }
}

export function generate(setup: Setup, start: number, tags: Category[]) {
  const { focus, pause, long, cycles, lastBreak, longEnabled, every } = setup;
  const whole = (n: number, min = 1) => Number.isInteger(n) && n >= min && n <= GROUP_MAX_ABS_MIN;
  if (!whole(start, 0) || !whole(focus.minutes) || !whole(pause.minutes, 0) || !whole(cycles) ||
      (longEnabled && (!whole(every) || !whole(long.minutes)))) {
    return { error: "Use whole minutes and cycles within seven days.", rows: [] };
  }
  if (!focus.topic.trim() || !pause.topic.trim()) return { error: "Enter both topics.", rows: [] };
  const details = (p: Setup[Interval]) => ({
    topic: p.topic.trim(), colour: p.colour, note: p.note,
    category_ids: p.tags.flatMap(uuid => tags.find(t => t.uuid === uuid)?.id ?? []),
  });
  const rows = buildPomodoroRows({
    workMin: focus.minutes, breakMin: pause.minutes, cycles, lastBreak,
    focusColour: focus.colour, focusTopic: focus.topic, breakColour: pause.colour, breakTopic: pause.topic,
    focus: details(focus), pause: details(pause),
    long: longEnabled ? { every, minutes: long.minutes, details: long.source || long.fallback ? details(long) : undefined } : undefined,
  }, start);
  return pomodoroFits(rows) ? { error: "", rows } : { error: "The routine would finish after Day 7.", rows: [] };
}
