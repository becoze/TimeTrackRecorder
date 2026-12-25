import { computed, inject, onMounted, provide, ref, shallowRef, watch, type InjectionKey } from "vue";
import { matchHomeFilter, type HomeFilter } from "../lib/review/homeFilter";
import type { ActivityObject } from "../lib/models/types";
import { buildDaySummary } from "../lib/review/daySummary";
import type { GapGhost } from "../lib/timeline/gapGhosts";
import { absoluteMinutes } from "../lib/timeline/aoInterval";
import { useActivities } from "./useActivities";
import { useCategories } from "./useCategories";
import { useTimelineViewport } from "./useTimelineViewport";
import { currentMinute } from "./useNowCluster";

export type { HomeFilter } from "../lib/review/homeFilter";

interface GapActions {
  forDay: (midnight: number) => GapGhost[];
  fill: (gap: GapGhost) => Promise<number | null>;
}

const key: InjectionKey<ReturnType<typeof provideHomeReview>> = Symbol("Home review");

/** Owned by this Home page. The left list stays mounted while the right swaps to the editor. */
export function provideHomeReview() {
  const { activities, select } = useActivities();
  const { categories, load } = useCategories();
  const { reviewDate: focusedDate, originDate } = useTimelineViewport();
  const now = currentMinute;
  const filter = ref<HomeFilter>(null);
  const hovered = ref<number | null>(null);
  const gaps = shallowRef<GapActions>();
  const matches = (ao: ActivityObject) => matchHomeFilter(ao, filter.value);
  const summary = computed(() => buildDaySummary(activities.value, focusedDate.value, categories.value, now.value));
  const midnight = computed(() => absoluteMinutes(originDate.value, focusedDate.value, 0));
  const openGaps = computed(() => {
    void now.value; // A trailing gap can grow into or out of the configured limit.
    return gaps.value?.forDay(midnight.value) ?? [];
  });
  const byId = computed(() => new Map(activities.value.map(ao => [ao.id, ao])));
  // Dismissing an untouched activity can remove the row under a stationary pointer.
  watch(byId, rows => {
    if (hovered.value != null && !rows.has(hovered.value)) hovered.value = null;
  });
  watch(focusedDate, () => { hovered.value = null; });
  onMounted(() => { void load(); });
  const reviewPosition = { expanded: false, offset: 0, atEnd: false, inspecting: ref(false) };
  const review = { summary, focusedDate, now, filter, hovered, gaps, midnight, openGaps, byId, matches, select, reviewPosition };
  provide(key, review);
  return review;
}

export function useHomeReview() {
  const review = inject(key);
  if (!review) throw new Error("A Home review requires its Home page");
  return review;
}
