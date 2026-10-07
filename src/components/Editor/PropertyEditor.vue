<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { useActivities } from "../../composables/useActivities";
import { useCreateMethod } from "../../composables/useCreateMethod";
import { useTimelineViewport } from "../../composables/useTimelineViewport";
import { listCategoryIdsForActivity } from "../../lib/db/activities";
import CategoryBranch from "../Library/CategoryBranch.vue";
import { COLOUR_CYCLE } from "../../lib/timeline/colourCycle";
import {
  aoLocalEndDate,
  aoLocalStartDate,
  aoLocalTimeLabels,
  encodeLocalEndpoints,
  isCrossLocalDay,
  isDotUtc,
  localDateMinutesToUtcIso,
  utcIsoToLocalParts,
} from "../../lib/timeline/aoInterval";
import { parseTimeToMinutes, snapMinutes } from "../../lib/timeline/timeMath";
import { DOING_END, isDoingEnd } from "../../lib/timeline/doing";
import {
  deleteWholePlanInstance,
  getLiveInstanceForActivity,
  listInstanceActivities,
  shiftPlanInstance,
  ungroupAndDeleteMember,
  ungroupPlanInstance,
  type PlanInstance,
} from "../../lib/db/planInstances";
import type { ActivityObject } from "../../lib/models/types";
import AoNoteEditor from "./AoNoteEditor.vue";
import CategoryTag from "../Library/CategoryTag.vue";
import { useCategories } from "../../composables/useCategories";
import { useTemplates } from "../../composables/useTemplates";

const router = useRouter();
const { selected, dismiss, update, remove, refresh, select } = useActivities();
const { load: loadCategories, flat: categoryFlat, tree: categoryTree } =
  useCategories();
const { load: loadTemplates, templates } = useTemplates();
const templatePick = ref("");
const { precisionBusy } = useCreateMethod();
const { animateJumpToDate } = useTimelineViewport();

const topic = ref("");
const note = ref("");
const noteEditorRef = ref<InstanceType<typeof AoNoteEditor> | null>(null);
const startDate = ref("");
const endDate = ref("");
const startTime = ref("00:00");
const endTime = ref("00:00");
const colour = ref<string | null>(null);
const categoryIds = ref<number[]>([]);
const tagPickOpen = ref(false);
const tagFieldRef = ref<HTMLElement | null>(null);
const tagAddRef = ref<HTMLButtonElement | null>(null);
const tagPopTop = ref(0);
const pickExpanded = ref<Record<number, boolean>>({});
const saveError = ref<string | null>(null);
const confirmDelete = ref(false);
const confirmUngroup = ref(false);
const plan = ref<PlanInstance | null>(null);
const planMembers = ref<ActivityObject[]>([]);
const groupStartDate = ref("");
const groupStartTime = ref("");
const confirmSwap = ref(false);
const pendingSwap = ref<{
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
} | null>(null);

let topicTimer: ReturnType<typeof setTimeout> | null = null;
let noteTimer: ReturnType<typeof setTimeout> | null = null;
let syncing = false;

const isOpen = computed(() => selected.value != null);
const isDoing = computed(
  () => selected.value != null && isDoingEnd(selected.value.end_at),
);
const isEvent = computed(() => {
  const ao = selected.value;
  if (!ao || isDoingEnd(ao.end_at)) return false;
  return isDotUtc(ao.start_at, ao.end_at);
});
const isDot = computed(
  () => isEvent.value,
);
const isMultiDay = computed(() => {
  const ao = selected.value;
  if (ao) return isCrossLocalDay(ao.start_at, ao.end_at);
  return startDate.value !== endDate.value;
});

function clearTimers() {
  if (topicTimer) {
    clearTimeout(topicTimer);
    topicTimer = null;
  }
  if (noteTimer) {
    clearTimeout(noteTimer);
    noteTimer = null;
  }
}

function hydrateTime(raw: string): string {
  const t = raw.slice(0, 5);
  return t === "24:00" ? "23:59" : t;
}

async function hydrateFromSelected() {
  const ao = selected.value;
  if (!ao) {
    topic.value = "";
    note.value = "";
    startDate.value = "";
    endDate.value = "";
    startTime.value = "00:00";
    endTime.value = "00:00";
    colour.value = null;
    categoryIds.value = [];
    tagPickOpen.value = false;
    saveError.value = null;
    confirmSwap.value = false;
    pendingSwap.value = null;
    return;
  }
  syncing = true;
  topic.value = ao.topic;
  note.value = ao.note ?? "";
  startDate.value = aoLocalStartDate(ao.start_at);
  endDate.value = aoLocalEndDate(ao.end_at);
  const labels = aoLocalTimeLabels(ao.start_at, ao.end_at);
  startTime.value = hydrateTime(labels.start_time);
  endTime.value = hydrateTime(labels.end_time);
  colour.value = ao.colour;
  categoryIds.value = [];
  saveError.value = null;
  confirmSwap.value = false;
  pendingSwap.value = null;
  try {
    categoryIds.value = await listCategoryIdsForActivity(ao.id);
  } catch (e) {
    console.error("Failed to load tags", e);
    categoryIds.value = ao.category_id != null ? [ao.category_id] : [];
  }
  syncing = false;
}

watch(
  () => selected.value?.id,
  (id) => {
    if (id == null) return;
    clearTimers();
    confirmDelete.value = false;
    confirmUngroup.value = false;
    void hydrateFromSelected();
    void loadPlan();
  },
  { immediate: true },
);

watch(
  () => selected.value,
  (ao) => {
    if (!ao || syncing) return;
    if (document.activeElement?.closest?.(".property-editor")) return;
    void hydrateFromSelected();
  },
  { deep: true },
);

async function persist(patch: {
  topic?: string;
  note?: string | null;
  colour?: string | null;
  category_id?: number | null;
  category_ids?: number[];
  start_at?: string;
  end_at?: string;
}) {
  const ao = selected.value;
  if (!ao) return;
  try {
    saveError.value = null;
    await update(ao.id, patch);
  } catch (e) {
    saveError.value = e instanceof Error ? e.message : String(e);
    console.error("Live save failed", e);
  }
}

async function loadPlan() {
  const ao = selected.value;
  const id = ao?.id;
  plan.value = null;
  planMembers.value = [];
  if (!ao || id == null) return;
  const inst = await getLiveInstanceForActivity(id);
  if (selected.value?.id !== id) return;
  plan.value = inst;
  if (!inst) return;
  const members = await listInstanceActivities(inst.id);
  if (selected.value?.id !== id) return;
  planMembers.value = members;
  const parts = utcIsoToLocalParts(inst.origin_at);
  groupStartDate.value = parts.date;
  groupStartTime.value = formatMinutes(parts.minutes);
}

function formatMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

const groupEndLabel = computed(() => {
  let best = 0;
  let label = "";
  for (const ao of planMembers.value) {
    const t = Date.parse(ao.end_at);
    if (!Number.isFinite(t) || t < best) continue;
    best = t;
    const parts = utcIsoToLocalParts(ao.end_at);
    label = `${parts.date} ${formatMinutes(parts.minutes)}`;
  }
  return label;
});

async function onGroupStartCommit() {
  if (!plan.value) return;
  const mins = snapMinutes(parseTimeToMinutes(groupStartTime.value));
  groupStartTime.value = formatMinutes(mins === 1440 ? 0 : mins);
  const next = localDateMinutesToUtcIso(groupStartDate.value, mins === 1440 ? 0 : mins);
  const delta = Date.parse(next) - Date.parse(plan.value.origin_at);
  if (!Number.isFinite(delta) || delta === 0) return;
  await shiftPlanInstance(plan.value.id, delta);
  await refresh();
  await loadPlan();
  await hydrateFromSelected();
}

async function confirmUngroupAction() {
  if (!plan.value) return;
  confirmUngroup.value = false;
  await ungroupPlanInstance(plan.value.id);
  plan.value = null;
  planMembers.value = [];
  await refresh();
}

function jumpMember(ao: ActivityObject) {
  const parts = utcIsoToLocalParts(ao.start_at);
  animateJumpToDate(parts.date, parts.minutes);
  void select(ao.id);
}

function onTopicInput() {
  if (syncing || !selected.value || plan.value) return;
  if (topicTimer) clearTimeout(topicTimer);
  topicTimer = setTimeout(() => {
    const value = topic.value.trim() || "untitled";
    void persist({ topic: value });
  }, 200);
}

function onNoteMarkdown(md: string) {
  note.value = md;
  if (syncing || !selected.value) return;
  if (noteTimer) clearTimeout(noteTimer);
  noteTimer = setTimeout(() => {
    void persist({ note: md });
  }, 200);
}

function onColourPick(hex: string) {
  if (plan.value) return;
  if (!selected.value) return;
  colour.value = hex;
  void persist({ colour: hex });
}

const selectedTags = computed(() =>
  categoryIds.value
    .map((id) => categoryFlat.value.find((r) => r.category.id === id)?.category)
    .filter((c): c is NonNullable<typeof c> => c != null),
);

function persistTagIds(next: number[]) {
  categoryIds.value = next;
  void persist({ category_ids: next });
}

function removeTag(id: number) {
  if (!selected.value || plan.value) return;
  persistTagIds(categoryIds.value.filter((x) => x !== id));
}

function toggleTag(id: number) {
  if (plan.value) return;
  if (!selected.value) return;
  if (categoryIds.value.includes(id)) {
    persistTagIds(categoryIds.value.filter((x) => x !== id));
    return;
  }
  persistTagIds([...categoryIds.value, id]);
}

function isPickSelected(id: number): boolean {
  return categoryIds.value.includes(id);
}

function isPickExpanded(id: number): boolean {
  return pickExpanded.value[id] !== false;
}

function togglePickExpand(id: number, e: Event) {
  e.stopPropagation();
  pickExpanded.value = {
    ...pickExpanded.value,
    [id]: !isPickExpanded(id),
  };
}

function pickRowStyle(): Record<string, string> {
  return {};
}

function closeTagPick() {
  tagPickOpen.value = false;
}

function toggleTagPick() {
  if (plan.value) return;
  // Pin the pop's top while open so wrapping chips don't shift it.
  if (!tagPickOpen.value) tagPopTop.value = (tagFieldRef.value?.offsetHeight ?? 0) + 4;
  tagPickOpen.value = !tagPickOpen.value;
}

function escapeTagPick() {
  const inPop = !!document.activeElement?.closest("[data-tag-pick]");
  closeTagPick();
  if (inPop) tagAddRef.value?.focus();
}

function onEditTags() {
  closeTagPick();
  void router.push("/library/categories");
}

function isTagPickToggle(el: EventTarget | null): boolean {
  return el instanceof Element && !!el.closest("[data-tag-pick-toggle]");
}

function onDocTagPickDown(e: PointerEvent) {
  if (!tagPickOpen.value) return;
  const t = e.target;
  if (t instanceof Element && t.closest("[data-tag-pick]")) return;
  if (isTagPickToggle(t)) return;
  closeTagPick();
}

async function onTemplateApply() {
  if (plan.value) return;
  const uuid = templatePick.value;
  templatePick.value = "";
  if (!uuid || !selected.value) return;
  const tpl = templates.value.find((t) => t.uuid === uuid);
  if (!tpl) return;
  const liveIds = new Set(categoryFlat.value.map((r) => r.category.id));
  const nextIds = tpl.category_ids.filter((id) => liveIds.has(id));
  syncing = true;
  topic.value = tpl.topic;
  colour.value = tpl.colour;
  categoryIds.value = nextIds;
  note.value = tpl.note ?? "";
  syncing = false;
  await persist({
    topic: tpl.topic,
    colour: tpl.colour,
    category_ids: nextIds,
    note: tpl.note,
  });
}

function normalizeTime(raw: string): string | null {
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(raw.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 24 || min < 0 || min > 59) return null;
  if (h === 24 && min !== 0) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

function normalizeDate(raw: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) return null;
  const t = Date.parse(`${raw.trim()}T00:00:00`);
  if (Number.isNaN(t)) return null;
  return raw.trim();
}

function stopDoingNow() {
  if (!selected.value || !isDoingEnd(selected.value.end_at)) return;
  void persist({ end_at: new Date().toISOString() });
}

function onDoingSwitch() {
  if (plan.value) return;
  if (!selected.value) return;
  if (isDoingEnd(selected.value.end_at)) {
    stopDoingNow();
    return;
  }
  void persist({ end_at: DOING_END });
}

function onEventSwitch() {
  if (plan.value) return;
  const ao = selected.value;
  if (!ao) return;
  if (isDotUtc(ao.start_at, ao.end_at) && !isDoingEnd(ao.end_at)) return;
  void persist({ end_at: ao.start_at });
}

function persistEndpoints(
  sDate: string,
  sTime: string,
  eDate: string,
  eTime: string,
) {
  const encoded = encodeLocalEndpoints(
    sDate,
    parseTimeToMinutes(sTime),
    eDate,
    parseTimeToMinutes(eTime),
  );
  void persist({ start_at: encoded.start_at, end_at: encoded.end_at });
}

function onScheduleCommit() {
  if (plan.value) return;
  if (syncing || !selected.value || confirmSwap.value) return;
  if (isDoingEnd(selected.value.end_at)) {
    const sDate = normalizeDate(startDate.value);
    const sTime = normalizeTime(startTime.value);
    if (!sDate || !sTime) {
      saveError.value = "Use a valid date and HH:MM";
      hydrateFromSelected();
      return;
    }
    startDate.value = sDate;
    startTime.value = sTime;
    void persist({
      start_at: localDateMinutesToUtcIso(sDate, parseTimeToMinutes(sTime)),
      end_at: DOING_END,
    });
    return;
  }
  const sDate = normalizeDate(startDate.value);
  const eDate = normalizeDate(endDate.value);
  const sTime = normalizeTime(startTime.value);
  const eTime = normalizeTime(endTime.value);
  if (!sDate || !eDate || !sTime || !eTime) {
    saveError.value = "Use a valid date and HH:MM";
    hydrateFromSelected();
    return;
  }
  startDate.value = sDate;
  endDate.value = eDate;
  startTime.value = sTime;
  endTime.value = eTime;

  const startMs = Date.parse(`${sDate}T${sTime}:00`);
  const endMs = Date.parse(`${eDate}T${eTime}:00`);
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
    saveError.value = "Use a valid date and HH:MM";
    hydrateFromSelected();
    return;
  }

  if (endMs < startMs) {
    pendingSwap.value = {
      startDate: sDate,
      startTime: sTime,
      endDate: eDate,
      endTime: eTime,
    };
    confirmSwap.value = true;
    saveError.value = null;
    return;
  }

  persistEndpoints(sDate, sTime, eDate, eTime);
}

function cancelSwap() {
  confirmSwap.value = false;
  pendingSwap.value = null;
  hydrateFromSelected();
}

function confirmSwapAction() {
  const pending = pendingSwap.value;
  if (!pending) {
    cancelSwap();
    return;
  }
  startDate.value = pending.endDate;
  startTime.value = pending.endTime;
  endDate.value = pending.startDate;
  endTime.value = pending.startTime;
  confirmSwap.value = false;
  pendingSwap.value = null;
  persistEndpoints(
    startDate.value,
    startTime.value,
    endDate.value,
    endTime.value,
  );
}

async function onClose() {
  clearTimers();
  confirmDelete.value = false;
  confirmSwap.value = false;
  pendingSwap.value = null;
  const ao = selected.value;
  if (ao) {
    const flushed = noteEditorRef.value?.flush?.() ?? note.value;
    note.value = flushed;
    const t = topic.value.trim() || "untitled";
    if (!plan.value && t !== ao.topic) await persist({ topic: t });
    if (flushed !== (ao.note ?? "")) await persist({ note: flushed });
  }
  await dismiss();
}

function onShowOnTimeline() {
  const ao = selected.value;
  if (!ao) return;
  const { date, minutes } = utcIsoToLocalParts(ao.start_at);
  animateJumpToDate(date, minutes);
}

function openDeleteConfirm() {
  confirmDelete.value = true;
}

function cancelDelete() {
  confirmDelete.value = false;
}

async function confirmDeleteAction(mode: "one" | "all" | "plain" = "plain") {
  const ao = selected.value;
  if (!ao) return;
  clearTimers();
  confirmDelete.value = false;
  try {
    if (plan.value && mode === "all") {
      await deleteWholePlanInstance(plan.value.id);
      plan.value = null;
      planMembers.value = [];
      await refresh();
      await dismiss();
      return;
    }
    if (plan.value) {
      await ungroupAndDeleteMember(ao.id);
      plan.value = null;
      planMembers.value = [];
      await refresh();
      await dismiss();
      return;
    }
    await remove(ao.id);
  } catch (e) {
    saveError.value = e instanceof Error ? e.message : String(e);
    console.error("Delete failed", e);
  }
}

function onKeydown(e: KeyboardEvent) {
  if (precisionBusy.value) return;

  if (e.key === "Escape") {
    if (tagPickOpen.value) {
      e.preventDefault();
      escapeTagPick();
      return;
    }
    if (confirmSwap.value) {
      e.preventDefault();
      cancelSwap();
      return;
    }
    if (confirmDelete.value) {
      e.preventDefault();
      confirmDelete.value = false;
      return;
    }
    if (!isOpen.value) return;
    e.preventDefault();
    void onClose();
    return;
  }

  if (e.key === "Delete") {
    if (!isOpen.value || !selected.value) return;
    const t = e.target as HTMLElement | null;
    if (
      t &&
      (t.tagName === "INPUT" ||
        t.tagName === "TEXTAREA" ||
        t.isContentEditable)
    ) {
      return;
    }
    e.preventDefault();
    openDeleteConfirm();
  }
}

watch(
  isOpen,
  (open) => {
    if (open) void loadTemplates();
  },
);

onMounted(() => {
  window.addEventListener("keydown", onKeydown);
  document.addEventListener("pointerdown", onDocTagPickDown, true);
  void loadCategories();
  void loadTemplates();
});

onUnmounted(() => {
  window.removeEventListener("keydown", onKeydown);
  document.removeEventListener("pointerdown", onDocTagPickDown, true);
  clearTimers();
});
</script>

<template>
  <aside
    class="property-editor"
    aria-label="Activity properties"
  >
    <header class="editor-head">
      <div class="editor-title">
        <span class="eyebrow">Activity</span>
        <span class="kind">{{ isDoing ? "Doing" : isDot ? "Dot" : "Line" }}</span>
      </div>
      <div class="editor-head-actions">
        <button
          type="button"
          class="btn-secondary btn-reveal"
          title="Scroll timeline to this activity’s start"
          @click="onShowOnTimeline"
        >
          Show on timeline
        </button>
        <button
          type="button"
          class="icon-btn"
          title="Close (Esc)"
          aria-label="Close editor"
          @click="onClose"
        >
          ✕
        </button>
      </div>
    </header>

    <div class="editor-body">
      <section v-if="plan" class="plan-block">
        <p class="label">Class</p>
        <p class="plan-name">{{ plan.name }}</p>
        <label class="field">
          <span class="label">Group start</span>
          <span class="schedule-grid">
            <input v-model="groupStartDate" type="date" class="input" @change="onGroupStartCommit" />
            <input
              v-model="groupStartTime"
              type="time"
              class="input"
              step="300"
              @change="onGroupStartCommit"
            />
          </span>
        </label>
        <p class="label">Group end</p>
        <p class="plan-name">{{ groupEndLabel }}</p>
        <button type="button" class="btn-secondary" @click="confirmUngroup = true">
          Ungroup
        </button>
        <ul class="plan-members">
          <li v-for="member in planMembers" :key="member.id">
            <button type="button" class="plan-member" @click="jumpMember(member)">
              {{ member.topic }}
            </button>
          </li>
        </ul>
      </section>

      <label class="field">
        <span class="label">Template</span>
        <select
          v-model="templatePick"
          class="input"
          :disabled="templates.length === 0 || plan != null"
          @change="onTemplateApply"
        >
          <option value="">None</option>
          <option
            v-for="tpl in templates"
            :key="tpl.id"
            :value="tpl.uuid"
          >
            {{ tpl.topic }}
          </option>
        </select>
      </label>

      <label class="field">
        <span class="label">Topic</span>
        <input
          v-model="topic"
          type="text"
          class="input"
          :disabled="plan != null"
          autocomplete="off"
          spellcheck="true"
          @input="onTopicInput"
        />
      </label>

      <div class="field">
        <span class="label">Colour</span>
        <div class="swatches" role="listbox" aria-label="Colour">
          <button
            v-for="hex in COLOUR_CYCLE"
            :key="hex"
            type="button"
            class="swatch"
            :class="{ active: colour?.toLowerCase() === hex.toLowerCase() }"
            :style="{ background: hex }"
            :title="hex"
            :aria-label="`Colour ${hex}`"
            :aria-selected="colour?.toLowerCase() === hex.toLowerCase()"
            role="option"
            :disabled="plan != null"
            @click="onColourPick(hex)"
          />
        </div>
      </div>

      <div ref="tagFieldRef" class="field tag-field">
        <span class="label">Tag</span>
        <div class="cat-picks" aria-label="Tag">
          <span v-for="cat in selectedTags" :key="cat.id" class="cat-pick">
            <CategoryTag
              :name="cat.name"
              :colour="cat.colour"
              :clearable="plan == null"
              @clear="removeTag(cat.id)"
            />
          </span>
          <button
            ref="tagAddRef"
            type="button"
            class="cat-add"
            data-tag-pick-toggle
            :disabled="plan != null"
            :aria-expanded="tagPickOpen"
            @click="toggleTagPick"
          >
            + Tags
          </button>
        </div>
        <div
          v-if="tagPickOpen"
          class="tag-pop"
          data-tag-pick
          :style="{ top: `${tagPopTop}px` }"
        >
          <div class="tag-pop-head">
            <span>Tags</span>
            <button type="button" class="tag-edit" @click="onEditTags">
              Edit tags
            </button>
          </div>
          <p v-if="categoryTree.length === 0" class="tag-empty">No tags yet.</p>
          <ul v-else class="tag-tree">
            <CategoryBranch
              v-for="node in categoryTree"
              :key="node.category.id"
              :node="node"
              :depth="0"
              :moving-id="null"
              :is-open="isPickSelected"
              :is-expanded="isPickExpanded"
              :row-style="pickRowStyle"
              pick-mode
              @toggle-expand="togglePickExpand"
              @pick="(c) => toggleTag(c.id)"
            />
          </ul>
        </div>
      </div>

      <div class="field">
        <span class="label">
          Schedule
          <span v-if="isMultiDay" class="overnight-tag">Multi-day</span>
        </span>
        <div class="schedule-grid">
          <label class="field">
            <span class="label-sub">Start date</span>
            <input
              v-model="startDate"
              type="date"
              class="input"
              @change="onScheduleCommit"
              @blur="onScheduleCommit"
              :disabled="plan != null"
            />
          </label>
          <label class="field">
            <span class="label-sub">Start time</span>
            <input
              v-model="startTime"
              type="time"
              class="input"
              step="300"
              @change="onScheduleCommit"
              @blur="onScheduleCommit"
              :disabled="plan != null"
            />
          </label>
          <label class="field">
            <span class="label-sub">End date</span>
            <input
              v-if="!isDoing"
              v-model="endDate"
              type="date"
              class="input"
              @change="onScheduleCommit"
              @blur="onScheduleCommit"
              :disabled="plan != null"
            />
            <input
              v-else
              class="input doing-end"
              type="text"
              readonly
              value="End now"
              @click="stopDoingNow"
            />
          </label>
          <label class="field">
            <span class="label-sub">End time</span>
            <input
              v-if="!isDoing"
              v-model="endTime"
              type="time"
              class="input"
              step="300"
              @change="onScheduleCommit"
              @blur="onScheduleCommit"
              :disabled="plan != null"
            />
            <input
              v-else
              class="input doing-end"
              type="text"
              readonly
              value="End now"
              @click="stopDoingNow"
            />
          </label>
          <div class="kind-switches">
            <button
              type="button"
              class="kind-switch"
              :disabled="plan != null"
              :class="{ on: isDoing }"
              @click="onDoingSwitch"
            >
              Doing
            </button>
            <button
              type="button"
              class="kind-switch"
              :disabled="plan != null"
              :class="{ on: isEvent }"
              @click="onEventSwitch"
            >
              Event
            </button>
          </div>
        </div>
      </div>

      <div class="field field--note">
        <span class="label">Note</span>
        <AoNoteEditor
          v-if="selected"
          :key="selected.id"
          ref="noteEditorRef"
          :model-value="note"
          @update:model-value="onNoteMarkdown"
        />
      </div>

      <p v-if="saveError" class="error">{{ saveError }}</p>
      <p class="hint">Changes save automatically. Esc closes. Delete removes.</p>

      <div class="danger-zone">
        <button
          type="button"
          class="btn-danger"
          @click="openDeleteConfirm"
        >
          Delete activity
        </button>
      </div>
    </div>

    <div
      v-if="confirmSwap"
      class="confirm-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="swap-title"
    >
      <div class="confirm-card">
        <div class="confirm-card-head">
          <h3 id="swap-title">End is before start</h3>
          <button
            type="button"
            class="icon-btn"
            title="Cancel"
            aria-label="Cancel swap"
            @click="cancelSwap"
          >
            ✕
          </button>
        </div>
        <p>
          Swap start and end so the activity is chronological?
        </p>
        <div class="confirm-actions">
          <button type="button" class="btn-secondary" @click="cancelSwap">
            Cancel
          </button>
          <button type="button" class="btn-primary" @click="confirmSwapAction">
            OK — swap
          </button>
        </div>
      </div>
    </div>

    <div
      v-if="confirmDelete"
      class="confirm-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-title"
    >
      <div class="confirm-card">
        <h3 id="delete-title">{{ plan ? "This activity is in a plan" : "Delete this activity?" }}</h3>
        <p v-if="plan">
          Ungroup and delete only this one, or delete the whole plan.
        </p>
        <p v-else>This removes it from the timeline. You can cancel if this was a mistake.</p>
        <div class="confirm-actions">
          <button type="button" class="btn-secondary" @click="cancelDelete">
            Cancel
          </button>
          <button
            v-if="plan"
            type="button"
            class="btn-danger"
            @click="confirmDeleteAction('one')"
          >
            Ungroup and delete this one
          </button>
          <button
            v-if="plan"
            type="button"
            class="btn-danger"
            @click="confirmDeleteAction('all')"
          >
            Delete the whole plan
          </button>
          <button
            v-if="!plan"
            type="button"
            class="btn-danger"
            @click="confirmDeleteAction('plain')"
          >
            Delete
          </button>
        </div>
      </div>
    </div>

    <div
      v-if="confirmUngroup"
      class="confirm-overlay"
      role="dialog"
      aria-modal="true"
    >
      <div class="confirm-card">
        <h3>Ungroup this plan?</h3>
        <p>Group rules end. Every activity stays where it is.</p>
        <div class="confirm-actions">
          <button type="button" class="btn-secondary" @click="confirmUngroup = false">
            Cancel
          </button>
          <button type="button" class="btn-primary" @click="confirmUngroupAction">
            Ungroup
          </button>
        </div>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.property-editor {
  /* existing anchor for plan block */
  position: relative;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--color-surface);
  font-family: var(--font-sans);
  box-sizing: border-box;
}

.editor-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-4);
  border-bottom: 1px solid var(--color-border);
  flex: 0 0 auto;
}

.editor-head-actions {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex-shrink: 0;
}

.btn-reveal {
  padding: var(--space-1) var(--space-2);
  font-size: 12px;
  white-space: nowrap;
}

.editor-title {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.eyebrow {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--color-text-muted);
}

.kind {
  font-size: 14px;
  font-weight: 600;
  color: var(--color-text);
}

.icon-btn {
  width: 28px;
  height: 28px;
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  border-radius: var(--radius-sm);
  cursor: pointer;
  color: var(--color-text);
  line-height: 1;
}

.icon-btn:hover {
  background: var(--color-bg);
}

.editor-body {
  padding: var(--space-4);
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  flex: 1;
  min-height: 0;
}

.field {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  min-width: 0;
}

.field--row {
  flex-direction: row;
  gap: var(--space-3);
}

.grow {
  flex: 1;
}

.schedule-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--space-3);
}

.kind-switches {
  grid-column: 1 / -1;
  display: flex;
  gap: 8px;
}

.kind-switch {
  border: 1px solid var(--color-border);
  background: var(--color-bg);
  color: var(--color-text-muted);
  border-radius: 999px;
  padding: 4px 10px;
  font: inherit;
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
}

.kind-switch.on {
  border-color: var(--color-accent);
  background: color-mix(in srgb, var(--color-accent) 16%, var(--color-surface));
  color: var(--color-text);
}

.doing-end {
  border-color: var(--color-accent);
  background: color-mix(in srgb, var(--color-accent) 16%, var(--color-surface));
  color: var(--color-text);
  cursor: pointer;
}

.label {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--color-text-muted);
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.label-sub {
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--color-text-muted);
}

.overnight-tag {
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.02em;
  text-transform: none;
  color: var(--color-accent);
  background: rgba(43, 108, 176, 0.12);
  padding: 1px 5px;
  border-radius: 2px;
}

.input {
  border: 1px solid var(--color-border);
  background: var(--color-bg);
  color: var(--color-text);
  border-radius: var(--radius-sm);
  padding: var(--space-2) var(--space-3);
  font: inherit;
  font-size: 13px;
}

.input:focus {
  outline: 2px solid color-mix(in srgb, var(--color-accent) 45%, transparent);
  outline-offset: 1px;
  background: var(--color-surface);
}

.textarea {
  resize: vertical;
  min-height: 8rem;
  line-height: 1.45;
  font-family: var(--font-mono);
  font-size: 12px;
}

.swatches {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.swatch {
  width: 24px;
  height: 24px;
  border-radius: var(--radius-sm);
  border: 2px solid transparent;
  cursor: pointer;
  padding: 0;
}

.swatch.active {
  border-color: var(--color-text);
  box-shadow: 0 0 0 2px var(--color-surface);
}

.swatch:hover {
  filter: brightness(0.95);
}

.cat-picks {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.cat-pick,
.cat-add {
  border: none;
  background: transparent;
  padding: 0;
}

.cat-add {
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  padding: 0.2rem 0.5rem;
  border-radius: 999px;
  border: 1px dashed var(--color-border);
  background: var(--color-bg);
  color: var(--color-text-muted);
  font-size: 12px;
  font-weight: 600;
}

.cat-add:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.tag-field {
  position: relative;
}

.tag-pop {
  position: absolute;
  z-index: 12;
  left: 0;
  right: 0;
  max-height: 18rem;
  overflow: auto;
  padding: 8px 8px 10px;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  box-shadow: 0 1px 4px color-mix(in srgb, var(--color-text) 18%, transparent);
}

.tag-pop-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.tag-edit {
  border: 1px solid var(--color-border);
  background: var(--color-bg);
  color: var(--color-text);
  border-radius: 6px;
  padding: 2px 7px;
  font: inherit;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0;
  text-transform: none;
  cursor: pointer;
}

.tag-empty {
  margin: 0;
  font-size: 12px;
  color: var(--color-text-muted);
}

.tag-tree {
  list-style: none;
  margin: 0;
  padding: 0 0 0 20px;
}

.error {
  margin: 0;
  font-size: 12px;
  color: var(--timeline-now);
}

.hint {
  margin: 0;
  font-size: 11px;
  color: var(--color-text-muted);
}

.danger-zone {
  margin-top: auto;
  padding-top: var(--space-3);
  border-top: 1px solid var(--color-border);
}

.btn-danger {
  width: 100%;
  border: 1px solid #c53030;
  background: #fff5f5;
  color: #c53030;
  border-radius: var(--radius-sm);
  padding: var(--space-2) var(--space-3);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.btn-danger:hover {
  background: #c53030;
  color: #fff;
}

.btn-secondary {
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  color: var(--color-text);
  border-radius: var(--radius-sm);
  padding: var(--space-2) var(--space-3);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.btn-secondary:hover {
  background: var(--color-bg);
}

.btn-primary {
  border: 1px solid var(--color-accent);
  background: var(--color-accent);
  color: #fff;
  border-radius: var(--radius-sm);
  padding: var(--space-2) var(--space-3);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.btn-primary:hover {
  filter: brightness(0.95);
}

.confirm-overlay {
  position: absolute;
  inset: 0;
  background: rgba(26, 29, 36, 0.35);
  display: grid;
  place-items: center;
  padding: var(--space-4);
  z-index: 2;
}

.confirm-card {
  width: 100%;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: var(--space-4);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.12);
}

.confirm-card-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-2);
  margin-bottom: var(--space-2);
}

.confirm-card-head h3 {
  margin: 0;
}

.confirm-card h3 {
  margin: 0 0 var(--space-2);
  font-size: 15px;
  font-weight: 700;
}

.confirm-card p {
  margin: 0 0 var(--space-4);
  font-size: 13px;
  color: var(--color-text-muted);
  line-height: 1.45;
}

.confirm-actions {
  display: flex;
  gap: var(--space-2);
  justify-content: flex-end;
}

.confirm-actions .btn-danger {
  width: auto;
}

.plan-block {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin-bottom: var(--space-4);
}

.plan-name {
  margin: 0;
  font-size: 13px;
}

.plan-members {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.plan-member {
  width: 100%;
  text-align: left;
  background: transparent;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: 6px 8px;
  color: inherit;
  cursor: pointer;
}
</style>
