import { ref, type Ref } from "vue";
import { getSetting, setSetting } from "../lib/db/settings";

export interface Setting<T> {
  value: Ref<T>;
  /** Reads the stored value (boot loads every setting once). Errors pass through. */
  load: () => Promise<void>;
  /** Shows `next` at once and saves it; on failure restores the previous value and throws. */
  set: (next: T) => Promise<void>;
}

const settings = new Map<string, Setting<unknown>>();

/** One persisted app setting, shared by every caller of the same key. `parse(null)` is the default. */
export function useSetting<T>(
  key: string,
  parse: (raw: string | null) => T,
  serialize: (value: T) => string,
): Setting<T> {
  const known = settings.get(key);
  if (known) return known as Setting<T>;
  const value = ref(parse(null)) as Ref<T>;
  const setting: Setting<T> = {
    value,
    async load() {
      value.value = parse(await getSetting(key));
    },
    async set(next) {
      const before = value.value;
      value.value = next;
      try {
        await setSetting(key, serialize(next));
      } catch (e) {
        value.value = before;
        throw e;
      }
    },
  };
  settings.set(key, setting as Setting<unknown>);
  return setting;
}
