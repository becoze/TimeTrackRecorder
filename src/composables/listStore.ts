import { ref, type Ref } from "vue";

/** Message text of anything thrown. */
export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * The state every list store keeps at module level: its rows, a load flag and the
 * last load error (shown by the views that list the rows).
 */
export function listStore<T>(read: () => Promise<T[]>, what: string) {
  const rows = ref([]) as Ref<T[]>;
  const loading = ref(false);
  const error = ref<string | null>(null);
  let loaded = false;
  let inFlight: Promise<void> | null = null;

  /** Re-reads every row (after a write that went around the store). */
  async function refresh() {
    loading.value = true;
    error.value = null;
    try {
      rows.value = await read();
      loaded = true;
    } catch (e) {
      error.value = errorText(e);
      console.error(`Failed to load ${what}`, e);
    } finally {
      loading.value = false;
    }
  }

  /** Reads once per session; later calls do nothing, calls made meanwhile share the read. */
  function load(): Promise<void> {
    if (loaded) return Promise.resolve();
    inFlight ??= refresh().finally(() => {
      inFlight = null;
    });
    return inFlight;
  }

  return { rows, loading, error, refresh, load };
}
