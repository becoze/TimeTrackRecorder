import { computed, ref, type ComputedRef, type Ref } from "vue";
import {
  createActivity,
  hardDeleteActivity,
  listActivities,
  softDeleteActivity,
  updateActivity,
  type CreateActivityInput,
  type UpdateActivityInput,
} from "../lib/db/activities";
import type { ActivityObject } from "../lib/models/types";

function isDiscardable(ao: ActivityObject): boolean {
  const topic = (ao.topic ?? "").trim().toLowerCase();
  const note = (ao.note ?? "").trim();
  return topic === "untitled" && note.length === 0;
}

export interface ActivitiesStore {
  activities: Ref<ActivityObject[]>;
  selectedId: Ref<number | null>;
  justCreatedId: Ref<number | null>;
  selected: ComputedRef<ActivityObject | null>;
  loading: Ref<boolean>;
  error: Ref<string | null>;
  refresh: () => Promise<void>;
  create: (input: CreateActivityInput) => Promise<ActivityObject>;
  select: (id: number | null) => Promise<void>;
  dismiss: () => Promise<void>;
  update: (id: number, patch: UpdateActivityInput) => Promise<ActivityObject>;
  /** Confirmed delete — soft tombstone + drop from list + clear selection. */
  remove: (id: number) => Promise<void>;
}

let singleton: ActivitiesStore | null = null;

function sortActivities(list: ActivityObject[]): ActivityObject[] {
  return [...list].sort((a, b) =>
    a.start_at === b.start_at
      ? a.id - b.id
      : a.start_at.localeCompare(b.start_at),
  );
}

function createStore(): ActivitiesStore {
  const activities = ref<ActivityObject[]>([]);
  const selectedId = ref<number | null>(null);
  const justCreatedId = ref<number | null>(null);
  const loading = ref(false);
  const error = ref<string | null>(null);

  const selected = computed(
    () => activities.value.find((a) => a.id === selectedId.value) ?? null,
  );

  async function refresh() {
    loading.value = true;
    error.value = null;
    try {
      activities.value = await listActivities();
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e);
      console.error("Failed to load activities", e);
    } finally {
      loading.value = false;
    }
  }

  /**
   * Leave selection; hard-delete brand-new empty untitled (never intentionally
   * saved). Any update() clears justCreatedId so later Delete is soft.
   */
  async function leaveSelection() {
    const id = selectedId.value;
    if (id == null) return;

    const ao = activities.value.find((a) => a.id === id);
    const shouldDiscard =
      justCreatedId.value === id && ao != null && isDiscardable(ao);

    selectedId.value = null;
    if (justCreatedId.value === id) justCreatedId.value = null;

    if (shouldDiscard) {
      try {
        await hardDeleteActivity(id);
        activities.value = activities.value.filter((a) => a.id !== id);
      } catch (e) {
        console.error("Silent hard-discard failed", e);
      }
    }
  }

  async function dismiss() {
    await leaveSelection();
  }

  async function select(id: number | null) {
    if (id === selectedId.value) return;
    await leaveSelection();
    selectedId.value = id;
  }

  async function create(input: CreateActivityInput): Promise<ActivityObject> {
    await leaveSelection();
    const row = await createActivity(input);
    activities.value = sortActivities([...activities.value, row]);
    justCreatedId.value = row.id;
    selectedId.value = row.id;
    return row;
  }

  async function update(
    id: number,
    patch: UpdateActivityInput,
  ): Promise<ActivityObject> {
    const row = await updateActivity(id, patch);
    activities.value = sortActivities(
      activities.value.map((a) => (a.id === id ? row : a)),
    );
    // First intentional edit → keep on dismiss; editor Delete uses soft-delete.
    if (justCreatedId.value === id) justCreatedId.value = null;
    return row;
  }

  async function remove(id: number): Promise<void> {
    await softDeleteActivity(id);
    activities.value = activities.value.filter((a) => a.id !== id);
    if (selectedId.value === id) selectedId.value = null;
    if (justCreatedId.value === id) justCreatedId.value = null;
  }

  return {
    activities,
    selectedId,
    justCreatedId,
    selected,
    loading,
    error,
    refresh,
    create,
    select,
    dismiss,
    update,
    remove,
  };
}

export function useActivities(): ActivitiesStore {
  if (!singleton) {
    singleton = createStore();
  }
  return singleton;
}
