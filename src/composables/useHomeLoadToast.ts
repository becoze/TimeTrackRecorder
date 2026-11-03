// Home's load error (V3.2 T50 Q9, contract INIT-7): a failed activities or plans read would look like
// an empty timeline, so Home says so in one error toast. Shown while Home is open with an error and
// gone when the error clears or Home closes (T50 CHK-2): it is Home's message, never stale elsewhere.
import { onScopeDispose, watch } from "vue";
import { useActivities } from "./useActivities";
import { usePlans } from "./usePlans";
import { useToasts } from "./useToasts";

export const HOME_LOAD_TOAST = "home-load";

/** The toast's description for the parts that failed, or null when none did. */
export function homeLoadDescription(failed: { part: string; error: string | null }[]): string | null {
  const lines = failed.filter((f) => f.error).map((f) => `${f.part}: ${f.error}`);
  return lines.length ? `Nothing was changed or lost. ${lines.join(" · ")}` : null;
}

/** Call once from Home's setup. */
export function useHomeLoadToast() {
  const activities = useActivities();
  const plans = usePlans();
  const { show, dismiss } = useToasts();
  const stop = watch(
    () => homeLoadDescription([
      { part: "Activities", error: activities.error.value },
      { part: "Plans", error: plans.error.value },
    ]),
    (description) => {
      if (description) show({ id: HOME_LOAD_TOAST, kind: "error", title: "Couldn't load your timeline", description });
      else dismiss(HOME_LOAD_TOAST);
    },
    { immediate: true },
  );
  onScopeDispose(() => {
    stop();
    dismiss(HOME_LOAD_TOAST);
  });
}
