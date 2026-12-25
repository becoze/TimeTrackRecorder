import { ref, type Ref } from "vue";
import { getSetting, setSetting } from "../lib/db/settings";

export interface Setting<T> {
  value: Ref<T>;
  /** Reads the stored value (boot loads every setting once). Errors pass through. */
  load: () => Promise<void>;
  /** Shows `next` at once. Only the latest save can revert to the last confirmed value. */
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
  let confirmed = value.value;
  let latest = Promise.resolve();
  const setting: Setting<T> = {
    value,
    async load() {
      confirmed = parse(await getSetting(key));
      value.value = confirmed;
    },
    set(next) {
      async function write(): Promise<void> {
        try {
          await setSetting(key, serialize(next));
          confirmed = next;
        } catch (e) {
          if (latest === pending) value.value = confirmed;
          throw e;
        }
      }
      // Keep writes for this key in order, even when the previous save failed.
      const pending = latest.then(write, write);
      latest = pending;
      value.value = next;
      return pending;
    },
  };
  settings.set(key, setting as Setting<unknown>);
  return setting;
}
