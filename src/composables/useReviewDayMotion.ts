import { computed, ref, watch, type Ref } from "vue";
import { useReduceMotion } from "./useReduceMotion";

/** Keep the activity list, clock and categories travelling in the same direction. */
export function useReviewDayMotion(date: Readonly<Ref<string>>) {
  const { effectiveReduce } = useReduceMotion();
  const later = ref(true);
  watch(date, (next, previous) => { later.value = next > previous; });
  return computed(() => {
    if (effectiveReduce.value) return undefined;
    return later.value ? "review-day-later" : "review-day-earlier";
  });
}
