// What the editor's Template field writes onto an activity (V3.4 T56): a template's topic, colour
// and live tags, or Blank, the activity as if just created. Neither touches the note: a note always
// stays through a template swap (Update Q12–Q13).
import type { ActivityObject, Template } from "../models/types";
import { nextColour } from "./colourCycle";

/** The fields a template pick writes; never `note`. */
export interface TemplatePatch {
  topic: string;
  colour: string;
  category_ids: number[];
}

/** A template's topic, colour and tags, dropping tags that no longer exist. */
export function templatePatch(
  tpl: Pick<Template, "topic" | "colour" | "category_ids">,
  liveTagIds: ReadonlySet<number>,
): TemplatePatch {
  return {
    topic: tpl.topic,
    colour: tpl.colour,
    category_ids: tpl.category_ids.filter((id) => liveTagIds.has(id)),
  };
}

/** Blank: what a new activity gets, "untitled", the cycle's colour and no tags. */
export function blankPatch(colour: string): TemplatePatch {
  return { topic: "untitled", colour, category_ids: [] };
}

/**
 * The colour Create would give now (`lib/db/activities.ts` createActivity): the one after the
 * newest live activity's colour in the cycle. `activities` are the store's live rows.
 */
export function newColour(activities: readonly Pick<ActivityObject, "id" | "colour">[]): string {
  let newest: Pick<ActivityObject, "id" | "colour"> | null = null;
  for (const a of activities) {
    if (a.colour != null && (newest == null || a.id > newest.id)) newest = a;
  }
  return nextColour(newest?.colour);
}
