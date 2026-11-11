<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { useActivities } from "../../composables/useActivities";
import { useCreateMethod } from "../../composables/useCreateMethod";
import { useTimelineViewport } from "../../composables/useTimelineViewport";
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
import { DOING_END, canStartDoing, isDoingEnd } from "../../lib/timeline/doing";
import type { ActivityObject } from "../../lib/models/types";
import AoNoteEditor from "./AoNoteEditor.vue";
import TagPicker from "../ui/TagPicker.vue";
import Icon from "../ui/Icon.vue";
import DialogShell from "../ui/DialogShell.vue";
import DeleteButton from "../ui/DeleteButton.vue";
import DatePicker from "../ui/DatePicker.vue";
import TimePicker from "../ui/TimePicker.vue";
import ListPicker, { type ListOption } from "../ui/ListPicker.vue";
import { useCategories } from "../../composables/useCategories";
import { useTemplates } from "../../composables/useTemplates";
import { usePlans } from "../../composables/usePlans";
import { vGridBlock } from "../../composables/gridPlacement";
import { blankPatch, newColour, templatePatch } from "../../lib/timeline/templateApply";
import { showDeleted } from "../../composables/deleteToast";

const {
  activities,
  selected,
  dismiss,
  update,
  startDoing,
  stopDoing,
  remove,
  select,
  saveError,
  showSaveError,
} = useActivities();
const { load: loadCategories, flat: categoryFlat } = useCategories();
const { load: loadTemplates, templates } = useTemplates();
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
const tagPicker = ref<InstanceType<typeof TagPicker> | null>(null);
const deleteBtn = ref<InstanceType<typeof DeleteButton> | null>(null);
const confirmUngroup = ref(false);
const {
  planOf,
  membersOf,
  shift: shiftPlan,
  ungroup,
  deleteOne,
  deleteAll,
} = usePlans();
const plan = computed(() => (selected.value ? planOf(selected.value.id) : null));
const planMembers = computed(() => (plan.value ? membersOf(plan.value.id) : []));
const groupStartDate = ref("");
const groupStartTime = ref("");

// Group start fields follow the plan: on selection change and after a shift.
watch(
  () => [selected.value?.id, plan.value?.origin_at] as const,
  ([, origin]) => {
    if (!origin) return;
    const parts = utcIsoToLocalParts(origin);
    groupStartDate.value = parts.date;
    groupStartTime.value = formatMinutes(parts.minutes);
  },
  { immediate: true },
);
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
/** Doing can't start here: a future activity or a plan member (`canStartDoing`); it can always be stopped. */
const doingLocked = computed(
  () =>
    !isDoing.value &&
    selected.value != null &&
    !canStartDoing(selected.value, { inPlan: plan.value != null }),
);
const isEvent = computed(() => {
  const ao = selected.value;
  if (!ao || isDoingEnd(ao.end_at)) return false;
  return isDotUtc(ao.start_at, ao.end_at);
});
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
    tagPicker.value?.close();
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
  categoryIds.value = [...ao.category_ids];
  saveError.value = null;
  confirmSwap.value = false;
  pendingSwap.value = null;
  syncing = false;
}

watch(
  () => selected.value?.id,
  (id) => {
    if (id == null) return;
    clearTimers();
    confirmUngroup.value = false;
    void hydrateFromSelected();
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
  category_ids?: number[];
  start_at?: string;
  end_at?: string;
}) {
  const ao = selected.value;
  if (!ao) return;
  await saving(update(ao.id, patch));
}

/** Runs an activity write; a failure shows in the error line. */
async function saving(write: Promise<unknown>) {
  try {
    saveError.value = null;
    await write;
  } catch (e) {
    showSaveError(e, "Live save failed");
  }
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
  try {
    await shiftPlan(plan.value.id, delta);
  } catch (e) {
    showSaveError(e, "Plan shift failed");
    return;
  }
  // The field still has focus, so the selection watch would skip the shifted times.
  await hydrateFromSelected();
}

// A time or date picker's confirm (V3.4 T52, T53): set the field, then save as the native input's
// change did.
function onGroupStartDatePick(iso: string) {
  groupStartDate.value = iso;
  void onGroupStartCommit();
}

function onStartDatePick(iso: string) {
  startDate.value = iso;
  onScheduleCommit();
}

function onEndDatePick(iso: string) {
  endDate.value = iso;
  onScheduleCommit();
}

function onGroupStartTimePick(hm: string) {
  groupStartTime.value = hm;
  void onGroupStartCommit();
}

function onStartTimePick(hm: string) {
  startTime.value = hm;
  onScheduleCommit();
}

function onEndTimePick(hm: string) {
  endTime.value = hm;
  onScheduleCommit();
}

async function confirmUngroupAction() {
  if (!plan.value) return;
  confirmUngroup.value = false;
  try {
    await ungroup(plan.value.id);
  } catch (e) {
    showSaveError(e, "Ungroup failed");
  }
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

function persistTagIds(next: number[]) {
  categoryIds.value = next;
  void persist({ category_ids: next });
}

/** The picker's new tag list: plan members are locked, and a selection is needed. */
function onTagIds(next: number[]) {
  if (!selected.value || plan.value) return;
  persistTagIds(next);
}

/** Blank's key in the Template field; a template's key is its uuid, so the two never meet. */
const BLANK_KEY = "blank";

/** The Template field's rows (T56): Blank first, marked as a reset, then each template and its colour. */
const templateOptions = computed<ListOption[]>(() => [
  { key: BLANK_KEY, label: "Blank", icon: "reset", hint: "new activity", rule: true },
  ...templates.value.map((tpl) => ({ key: tpl.uuid, label: tpl.topic, swatch: tpl.colour })),
]);

function pickedTemplate(uuid: string) {
  const tpl = templates.value.find((t) => t.uuid === uuid);
  if (!tpl) return null;
  return templatePatch(tpl, new Set(categoryFlat.value.map((r) => r.category.id)));
}

/** Blank or a template sets topic, colour and tags; the note always stays (T56 Update). */
async function onTemplateApply(key: string) {
  if (plan.value || !selected.value) return;
  const patch = key === BLANK_KEY ? blankPatch(newColour(activities.value)) : pickedTemplate(key);
  if (!patch) return;
  syncing = true;
  topic.value = patch.topic;
  colour.value = patch.colour;
  categoryIds.value = patch.category_ids;
  syncing = false;
  await persist(patch);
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
  void saving(stopDoing(selected.value.id));
}

function onDoingSwitch() {
  if (plan.value) return;
  if (!selected.value) return;
  if (isDoingEnd(selected.value.end_at)) {
    stopDoingNow();
    return;
  }
  void saving(startDoing(selected.value.id, { inPlan: plan.value != null }));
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

/** The trash opens its cross and tick (the Delete key too, T57 Q10). */
function openDeleteConfirm() {
  deleteBtn.value?.open();
}

async function confirmDeleteAction(mode: "one" | "all" | "plain" = "plain") {
  const ao = selected.value;
  if (!ao) return;
  const p = plan.value;
  const count = planMembers.value.length;
  clearTimers();
  try {
    // All three end the same way: rows leave the store, the selection clears.
    if (p && mode === "all") await deleteAll(p.id);
    else if (p) await deleteOne(ao.id);
    else await remove(ao.id);
  } catch (e) {
    showSaveError(e, "Delete failed");
    return;
  }
  showDeleted(p && mode === "all" ? `Plan “${p.name}” · ${count} activities` : `Activity “${ao.topic}”`);
}

/** The tick, or a plan member's bubble choice (T57 Q3). */
function onDeleteConfirm(choice?: string) {
  void confirmDeleteAction(choice === "all" || choice === "one" ? choice : "plain");
}

/** Esc closes the innermost thing first: tag pop, then the editor (a confirm's Esc is DialogShell's). */
function onEscape(e: KeyboardEvent) {
  if (tagPicker.value?.isOpen) {
    e.preventDefault();
    tagPicker.value.escape();
    return;
  }
  if (!isOpen.value) return;
  e.preventDefault();
  void onClose();
}

/** Typing in a text field (not a select or button), where Delete edits text. */
function isTypingTarget(t: HTMLElement | null): boolean {
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
}

/** Delete asks to delete the open activity, unless the key is editing text. */
function onDeleteKey(e: KeyboardEvent) {
  if (!isOpen.value || !selected.value) return;
  if (isTypingTarget(e.target as HTMLElement | null)) return;
  e.preventDefault();
  openDeleteConfirm();
}

function onKeydown(e: KeyboardEvent) {
  if (precisionBusy.value) return;
  if (e.key === "Escape") onEscape(e);
  else if (e.key === "Delete") onDeleteKey(e);
}

watch(
  isOpen,
  (open) => {
    if (open) void loadTemplates();
  },
);

onMounted(() => {
  window.addEventListener("keydown", onKeydown);
  void loadCategories();
  void loadTemplates();
});

onUnmounted(() => {
  window.removeEventListener("keydown", onKeydown);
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
        <span class="kind">{{ isDoing ? "Doing" : isEvent ? "Dot" : "Line" }}</span>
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
          <Icon name="close" />
        </button>
      </div>
    </header>

    <div class="editor-body">
      <!-- 32: its margin and the body gap follow it. -->
      <section v-if="plan" v-grid-block="32" class="plan-block">
        <p class="label">Class</p>
        <p class="plan-name">{{ plan.name }}</p>
        <div class="field">
          <span class="label">Group start</span>
          <span class="schedule-grid">
            <DatePicker
              :model-value="groupStartDate"
              label="Group start date"
              @update:model-value="onGroupStartDatePick"
            />
            <TimePicker
              :model-value="groupStartTime"
              label="Group start time"
              :step="5"
              @update:model-value="onGroupStartTimePick"
            />
          </span>
        </div>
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

      <div class="field">
        <span class="label">Template</span>
        <ListPicker
          label="Template"
          prompt="Apply a template"
          :options="templateOptions"
          :disabled="plan != null"
          @pick="onTemplateApply"
        />
      </div>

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

      <TagPicker
        ref="tagPicker"
        class="field"
        :model-value="categoryIds"
        :disabled="plan != null"
        @update:model-value="onTagIds"
      >
        <template #label><span class="label">Tag</span></template>
      </TagPicker>

      <div class="field">
        <span class="label">
          Schedule
          <span v-if="isMultiDay" class="overnight-tag">Multi-day</span>
        </span>
        <div class="schedule-grid">
          <div class="field">
            <span class="label-sub">Start date</span>
            <DatePicker
              :model-value="startDate"
              label="Start date"
              :disabled="plan != null"
              @update:model-value="onStartDatePick"
            />
          </div>
          <div class="field">
            <span class="label-sub">Start time</span>
            <TimePicker
              :model-value="startTime"
              label="Start time"
              :step="5"
              :disabled="plan != null"
              @update:model-value="onStartTimePick"
            />
          </div>
          <div class="field">
            <span class="label-sub">End date</span>
            <DatePicker
              v-if="!isDoing"
              :model-value="endDate"
              label="End date"
              :disabled="plan != null"
              @update:model-value="onEndDatePick"
            />
            <input
              v-else
              class="input doing-end"
              type="text"
              readonly
              aria-label="End date"
              value="End now"
              @click="stopDoingNow"
            />
          </div>
          <div class="field">
            <span class="label-sub">End time</span>
            <TimePicker
              v-if="!isDoing"
              :model-value="endTime"
              label="End time"
              :step="5"
              :disabled="plan != null"
              @update:model-value="onEndTimePick"
            />
            <input
              v-else
              class="input doing-end"
              type="text"
              readonly
              aria-label="End time"
              value="End now"
              @click="stopDoingNow"
            />
          </div>
          <div class="kind-switches">
            <button
              type="button"
              class="kind-switch"
              :disabled="plan != null || doingLocked"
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

      <p v-if="saveError" class="error error-line">{{ saveError }}</p>
      <p class="hint">Changes save automatically. Esc closes. Delete removes.</p>

      <div class="danger-zone">
        <DeleteButton
          ref="deleteBtn"
          label="Delete activity"
          :tick="plan == null"
          bubble-side="above"
          @confirm="onDeleteConfirm"
        >
          <template #bubble="{ confirm }">
            <template v-if="plan">
              <p class="bubble-title">This activity is in a plan</p>
              <div class="bubble-actions">
                <button type="button" class="btn-secondary" @click="confirm('one')">Only this one</button>
                <button type="button" class="btn-danger" @click="confirm('all')">Whole plan</button>
              </div>
            </template>
            <template v-else>
              <p class="bubble-title">Delete this activity?</p>
              <p class="bubble-warn">Can't be undone</p>
            </template>
          </template>
        </DeleteButton>
      </div>
    </div>

    <DialogShell v-if="confirmSwap" title="End is before start" @cancel="cancelSwap">
      <p>
        Swap start and end so the activity is chronological?
      </p>
      <template #actions>
        <button type="button" class="btn-secondary" @click="cancelSwap">
          Cancel
        </button>
        <button type="button" class="btn-primary" @click="confirmSwapAction">
          OK — swap
        </button>
      </template>
    </DialogShell>

    <DialogShell v-if="confirmUngroup" title="Ungroup this plan?" @cancel="confirmUngroup = false">
      <p>Group rules end. Every activity stays where it is.</p>
      <template #actions>
        <button type="button" class="btn-secondary" @click="confirmUngroup = false">
          Cancel
        </button>
        <button type="button" class="btn-primary" @click="confirmUngroupAction">
          Ungroup
        </button>
      </template>
    </DialogShell>
  </aside>
</template>

<style scoped src="../../styles/shared/editor.css"></style>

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
.editor-head-actions {
  display: flex;
  align-items: center;
  gap: var(--u-1);
  flex-shrink: 0;
}

.btn-reveal {
  white-space: nowrap;
}

.icon-btn:hover {
  background: var(--color-border);
}

.field--row {
  flex-direction: row;
  gap: var(--u-2);
}

.grow {
  flex: 1;
}

.schedule-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--u-2);
}

.kind-switches {
  grid-column: 1 / -1;
  display: flex;
  gap: var(--u-1);
}

.doing-end {
  cursor: pointer;
}

.label {
  display: inline-flex;
  align-items: center;
  gap: var(--u-1);
}

.overnight-tag {
  font-size: var(--size-label);
  font-weight: 700;
  letter-spacing: 0.02em;
  text-transform: none;
  color: var(--color-accent);
  background: var(--color-bg);
  padding: 0 var(--u-1);
  border-radius: 2px;
  line-height: var(--lh-label);
}
.swatch:hover {
  filter: brightness(0.95);
}

.btn-secondary:hover {
  background: var(--color-border);
}

.plan-block {
  display: flex;
  flex-direction: column;
  gap: var(--u-1);
  margin-bottom: var(--u-2);
}

/* The delete bubble (T57 Q3, Q9): the question, then a warning or a plan member's two choices. */
.bubble-title {
  margin: 0;
  font-weight: 700;
}
.bubble-warn {
  margin: 0;
  color: var(--color-danger);
}
.bubble-actions {
  display: flex;
  gap: var(--u-1);
  margin-top: var(--u-1);
}
.plan-name {
  margin: 0;
  font-size: var(--size-body);
}

.plan-members {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--u-1);
}

.plan-member {
  width: 100%;
  text-align: left;
  background: var(--color-bg);
  height: var(--control-h);
  padding: 0 var(--u-1);
  color: inherit;
  cursor: pointer;
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
}
</style>
