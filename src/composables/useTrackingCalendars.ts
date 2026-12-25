import { computed } from "vue";
import { readCalendars, type TrackingSettings, type TrackingTab } from "../lib/review/trackingCalendar";
import { useSetting } from "./useSetting";

const { value: book, load, set } = useSetting("tracking_calendars", readCalendars, JSON.stringify);
const current = computed(() => book.value.tabs[book.value.active]);

/** Changes stay in the device's UI preferences. Neither browsing nor closing a tab edits an activity. */
export function useTrackingCalendars() {
  function switchTab(active: number) {
    return set({ ...book.value, active });
  }

  function addTab(settings: TrackingSettings) {
    const tab = { ...settings, month: current.value.month, selected: null };
    const tabs = [...book.value.tabs, tab];
    return set({ active: tabs.length - 1, tabs });
  }

  function updateTab(fields: Partial<TrackingTab>) {
    const { active, tabs } = book.value;
    return set({ active, tabs: tabs.map((tab, i) => i === active ? { ...tab, ...fields } : tab) });
  }

  function removeTab(index: number) {
    const { active, tabs } = book.value;
    if (tabs.length === 1) return Promise.resolve();
    const remaining = tabs.filter((_, i) => i !== index);
    return set({ active: index < active ? active - 1 : Math.min(active, remaining.length - 1), tabs: remaining });
  }

  return { book, current, load, switchTab, addTab, updateTab, removeTab };
}
