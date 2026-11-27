<script setup lang="ts">
// The property editor (the Home pane's activity page), V3.4 T59 design D · Metro: the activity's
// colour as a band (ActivityBand), its line down the page through Start and End whose numbers are
// the time and date pickers, then small stops for the group, tags, kind and note (MetroLine); the
// note opens as a sheet over the line while the band folds to a strip. This file keeps every value
// and write; the two parts only draw.
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { useActivities } from "../../composables/useActivities";
import { useCreateMethod } from "../../composables/useCreateMethod";
import { useTimelineViewport } from "../../composables/useTimelineViewport";
import {
  aoLocalEndDate,
  aoLocalStartDate,
  aoDurationMinutes,
  aoLocalTimeLabels,
  encodeLocalEndpoints,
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
import type { ListOption } from "../ui/ListPicker.vue";
import { useCategories } from "../../composables/useCategories";
import { useTemplates } from "../../composables/useTemplates";
import { usePlans } from "../../composables/usePlans";
import { HOME_HISTORY, asOneStep, closeHistoryBurst } from "../../composables/canvasHistory";
import { useCanvasHistory } from "../../composables/useCanvasHistory";
import { endSession } from "../../composables/positionSession";
import type { StepHint } from "../../lib/history/step";
import { blankPatch, newColour, templatePatch } from "../../lib/timeline/templateApply";
import { showDeleted } from "../../composables/deleteToast";
import { useMinuteClock } from "../../composables/useMinuteClock";
import { formatDuration } from "../../lib/review/daySummary";
import { dayGap, dayLabel } from "../../lib/time/datePicker";
import { notePreview } from "../../lib/timeline/notePreview";
import ActivityBand from "./ActivityBand.vue";
import MetroLine from "./MetroLine.vue";
import { useReduceMotion } from "../../composables/useReduceMotion";
import { editorMotionCssVars } from "../../lib/motion/editorMotion";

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
/** The note's sheet is up over the line (Q9). */
const noting = ref(false);
/** The editor's motion as variables for the band, the line and the sheet; 0ms when reduced (CHK-1, CHK-2). */
const { effectiveReduce } = useReduceMotion();
const motion = computed(() => editorMotionCssVars(effectiveReduce.value));
/** The trash's group is open: the band's Show on timeline gives way (Q15). */
const trashReach = ref(0);

/**
 * The band lies over the top of the page's scroller (S5.2): the content starts under it and scrolls
 * beneath it, and an open picker may rise over it. Its height, measured as it folds, places them.
 */
const bandRef = ref<InstanceType<typeof ActivityBand> | null>(null);
const bandHeight = ref(0);
let bandObserver: ResizeObserver | null = null;
const now = useMinuteClock();

/** How the line ends: the End ring, the Doing arrowhead (Q5), or at Start for a Dot (Q6). */
const lineEnd = computed<"ring" | "head" | "none">(() => {
  if (isDoing.value) return "head";
  return isEvent.value ? "none" : "ring";
});
const kindLabel = computed(() => {
  if (isDoing.value) return "Doing";
  return isEvent.value ? "Dot" : "Line";
});
/** On the line between the stations: the length, or so far while Doing (the clock ticks it). */
const durationText = computed(() => {
  const ao = selected.value;
  if (!ao) return "";
  return formatDuration(aoDurationMinutes(ao.start_at, ao.end_at, now.value));
});
const nowText = computed(() => formatMinutes(now.value.getHours() * 60 + now.value.getMinutes()));
/** End's date (Q4): "Same day", or its day with "+1 day". */
const endGap = computed(() => (startDate.value && endDate.value ? dayGap(startDate.value, endDate.value) : 0));
const endDayText = computed(() => (endGap.value === 0 ? "Same day" : dayLabel(endDate.value)));
const endPlus = computed(() => {
  if (endGap.value <= 0) return "";
  return `+${endGap.value} day${endGap.value > 1 ? "s" : ""}`;
});
const notePreviewText = computed(() => notePreview(note.value));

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
    closeHistoryBurst(HOME_HISTORY); // a field's burst ends with its activity (V3.4 T63 Q5)
    if (id == null) return;
    clearTimers();
    confirmUngroup.value = false;
    noting.value = false;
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

/** The last save in flight, so a field's burst closes after it lands (V3.4 T63 Q5). */
let lastSave: Promise<unknown> = Promise.resolve();

async function persist(
  patch: {
    topic?: string;
    note?: string | null;
    colour?: string | null;
    category_ids?: number[];
    start_at?: string;
    end_at?: string;
  },
  mergeKey?: string,
) {
  const ao = selected.value;
  if (!ao) return;
  lastSave = saving(update(ao.id, patch, { mergeKey }));
  await lastSave;
}

function saveTopic() {
  const id = selected.value?.id;
  return persist({ topic: topic.value.trim() || "untitled" }, `topic:${id}`);
}

function saveNote() {
  const id = selected.value?.id;
  return persist({ note: note.value }, `note:${id}`);
}

/**
 * Focus left the editor: what is still waiting is saved now and the typing burst ends, so the
 * next edit of that field is a new step (V3.4 T63 Q5).
 */
async function endBurst() {
  const pending: Promise<unknown>[] = [lastSave];
  if (topicTimer) pending.push(saveTopic());
  if (noteTimer) pending.push(saveNote());
  clearTimers();
  await Promise.all(pending);
  closeHistoryBurst(HOME_HISTORY);
}

/** The first press or focus in the editor ends the canvas's position session, even with no edit (V3.4 T68 rule 5). */
function leaveCanvas() {
  void endSession();
}

function onFocusOut() {
  void endBurst();
}

// An undo, redo or jump may have changed the open activity: show it as stored (V3.4 T63 Q9).
watch(useCanvasHistory().revision, () => {
  void hydrateFromSelected();
});

/** Template or Blank: topic, colour and tags in one write, named for the history (Q24). */
function applyNamed(patch: Parameters<typeof persist>[0], hint: StepHint) {
  return asOneStep(HOME_HISTORY, hint, () => persist(patch));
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

/** A Dot's one station moves both ends together (Q6). */
function mirrorDot() {
  if (!isEvent.value) return;
  endDate.value = startDate.value;
  endTime.value = startTime.value;
}

function onStartDatePick(iso: string) {
  startDate.value = iso;
  mirrorDot();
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
  mirrorDot();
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
    topicTimer = null;
    void saveTopic();
  }, 200);
}

/** The band's topic: typed, then saved as before (a short pause). */
function onTopic(value: string) {
  topic.value = value;
  onTopicInput();
}

function onNoteMarkdown(md: string) {
  note.value = md;
  if (syncing || !selected.value) return;
  if (noteTimer) clearTimeout(noteTimer);
  noteTimer = setTimeout(() => {
    noteTimer = null;
    void saveNote();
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
  const name = templates.value.find((t) => t.uuid === key)?.topic ?? "";
  syncing = true;
  topic.value = patch.topic;
  colour.value = patch.colour;
  categoryIds.value = patch.category_ids;
  syncing = false;
  await applyNamed(patch, key === BLANK_KEY ? { verb: "blank" } : { verb: "template", name });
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

/**
 * Esc closes the innermost thing first: the tag pop, then the note's sheet (Q9), then the editor
 * (a picker's, the trash's and a dialog's Esc stop at them).
 */
function onEscape(e: KeyboardEvent) {
  if (tagPicker.value?.isOpen) {
    e.preventDefault();
    tagPicker.value.escape();
    return;
  }
  if (noting.value) {
    e.preventDefault();
    noting.value = false;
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
  const band = bandRef.value?.$el as HTMLElement | undefined;
  if (band && typeof ResizeObserver !== "undefined") {
    bandObserver = new ResizeObserver(() => (bandHeight.value = band.offsetHeight));
    bandObserver.observe(band);
  }
  window.addEventListener("keydown", onKeydown);
  void loadCategories();
  void loadTemplates();
});

onUnmounted(() => {
  bandObserver?.disconnect();
  window.removeEventListener("keydown", onKeydown);
  clearTimers();
});
</script>

<template>
  <aside
    class="property-editor"
    aria-label="Activity properties"
    :style="{ '--band-h': `${bandHeight}px`, ...motion }"
    @focusout="onFocusOut"
    @pointerdown.capture="leaveCanvas"
    @focusin="leaveCanvas"
  >
    <ActivityBand
      ref="bandRef"
      class="band-over"
      :trash-reach="trashReach"
      :colour="colour"
      :topic="topic"
      :kind="kindLabel"
      :locked="plan != null"
      :folded="noting"
      :template-options="templateOptions"
      @update:topic="onTopic"
      @pick-template="onTemplateApply"
      @pick-colour="onColourPick"
      @show="onShowOnTimeline"
      @close="onClose"
    >
      <template #delete>
        <DeleteButton
          ref="deleteBtn"
          look="on-colour"
          label="Delete activity"
          align="end"
          within=".property-editor"
          :tick="plan == null"
          @confirm="onDeleteConfirm"
          @open="(_open: boolean, reach: number) => (trashReach = reach)"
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
      </template>
    </ActivityBand>

    <div class="editor-body" :inert="noting || undefined">
        <p v-if="saveError" class="error error-line band-error">{{ saveError }}</p>
        <MetroLine :colour="colour" :end="lineEnd">
          <template #start>
            <div class="sl">
              <span class="label">{{ isEvent ? "At" : "Start" }}</span>
              <DatePicker
                look="station"
                :text="startDate ? dayLabel(startDate) : ''"
                :model-value="startDate"
                label="Start date"
                :disabled="plan != null"
                @update:model-value="onStartDatePick"
              />
            </div>
            <TimePicker
              look="station"
              :model-value="startTime"
              label="Start time"
              :disabled="plan != null"
              @update:model-value="onStartTimePick"
            />
          </template>
          <template #duration>
            <strong class="num">{{ durationText }}</strong>
            {{ isDoing ? "so far" : "on the line" }}<span v-if="plan"> · Set by the group</span>
          </template>
          <template #end>
            <template v-if="isDoing">
              <div class="sl"><span class="label">Now</span></div>
              <div class="now-row">
                <span class="now num">{{ nowText }}</span>
                <button type="button" class="btn-primary" @click="stopDoingNow">End now</button>
              </div>
            </template>
            <template v-else>
              <div class="sl">
                <span class="label">End</span>
                <DatePicker
                  look="station"
                  :text="endDayText"
                  :model-value="endDate"
                  label="End date"
                  :disabled="plan != null"
                  @update:model-value="onEndDatePick"
                />
                <span v-if="endPlus" class="plus">{{ endPlus }}</span>
              </div>
              <TimePicker
                look="station"
                :model-value="endTime"
                label="End time"
                :disabled="plan != null"
                @update:model-value="onEndTimePick"
              />
            </template>
          </template>
          <template v-if="plan" #group>
            <span class="label">Group · {{ plan.name }}</span>
            <div class="group-start">
              <span class="label-sub">Starts</span>
              <DatePicker
                :model-value="groupStartDate"
                label="Group start date"
                @update:model-value="onGroupStartDatePick"
              />
              <TimePicker
                :model-value="groupStartTime"
                label="Group start time"
                @update:model-value="onGroupStartTimePick"
              />
            </div>
            <p class="plan-name"><span class="label-sub">Ends</span> {{ groupEndLabel }}</p>
            <ul class="plan-members">
              <li v-for="member in planMembers" :key="member.id">
                <button type="button" class="plan-member" @click="jumpMember(member)">
                  {{ member.topic }}
                </button>
              </li>
            </ul>
            <button type="button" class="btn-secondary" @click="confirmUngroup = true">Ungroup</button>
          </template>
          <template #tags>
            <TagPicker
              ref="tagPicker"
              class="tags"
              :model-value="categoryIds"
              :disabled="plan != null"
              @update:model-value="onTagIds"
            >
              <template #label><span class="label">Tags</span></template>
            </TagPicker>
          </template>
          <template #kind>
            <span class="label">Kind</span>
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
          </template>
          <template #note>
            <span class="label">Note</span>
            <p class="note-preview">{{ notePreviewText || "Write a note…" }}</p>
            <button type="button" class="btn-secondary note-open" @click="noting = true">
              Open note <Icon name="chevron" class="up" />
            </button>
          </template>
          <template #hint>
            <p class="hint">Changes save automatically. Esc closes. Delete removes.</p>
          </template>
        </MetroLine>
      </div>

      <section class="note-sheet" :class="{ on: noting }" aria-label="Note" :inert="!noting || undefined">
        <div class="sheet-head">
          <span class="label">Note</span>
          <button type="button" class="btn-secondary" @click="noting = false">
            Fold <Icon name="chevron" />
          </button>
        </div>
        <div class="sheet-body">
          <AoNoteEditor
            v-if="selected"
            :key="selected.id"
            ref="noteEditorRef"
            fill
            :model-value="note"
            @update:model-value="onNoteMarkdown"
          />
        </div>
      </section>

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
/* The band over the page's top (S5.2): above the line, below an open picker (z 12). */
.band-over {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  z-index: 3;
}
.band-error {
  margin: var(--u-1) var(--pad) 0;
}
/* The page scrolls the whole editor's height, its content starting under the band, so a picker's
   clipping area takes in the band (S5.2); the line starts at the band's edge (S5.1). The thin 4px
   Grey scrollbar, shown while pointing at or working in the page, runs below the band (Q10). */
.editor-body {
  position: absolute;
  inset: 0;
  display: block;
  padding: var(--band-h) 0 0;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: transparent transparent;
}
.editor-body:hover,
.editor-body:focus-within {
  scrollbar-color: var(--color-text-muted) transparent;
}
.editor-body::-webkit-scrollbar {
  width: var(--scrollbar-w);
}
.editor-body::-webkit-scrollbar-track {
  margin-top: var(--band-h);
}
.editor-body::-webkit-scrollbar-thumb {
  background: transparent;
  border-radius: 999px;
}
.editor-body:hover::-webkit-scrollbar-thumb {
  background: var(--color-text-muted);
}
/* A station: its label row (the date beside it), then its time. */
.sl {
  display: flex;
  align-items: center;
  gap: var(--u-1);
  height: var(--control-h);
}
.plus {
  font-size: var(--size-label);
  line-height: var(--lh-label);
  font-weight: 700;
  padding: 0 calc(var(--u-1) / 2);
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  background: var(--color-text);
  color: var(--color-on-accent);
}
.now-row {
  display: flex;
  align-items: center;
  gap: var(--u-2);
  height: calc(var(--u-1) * 5);
}
.now {
  font-size: var(--size-page);
  line-height: var(--lh-page);
  font-weight: 700;
}
.num {
  font-variant-numeric: tabular-nums;
}
.group-start {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) minmax(0, 1fr);
  align-items: center;
  gap: var(--u-1);
  width: 100%;
}
.tags {
  width: 100%;
}
.kind-switches {
  display: flex;
  gap: var(--u-1);
}
.note-preview {
  margin: 0;
  color: var(--color-text-muted);
  line-height: var(--lh-prose);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.up {
  transform: rotate(180deg);
}
.note-open,
.sheet-head .btn-secondary {
  display: inline-flex;
  align-items: center;
  gap: calc(var(--u-1) / 2);
}
/* The note's sheet (Q9): rises over the line while the band folds; Fold or Esc drops it. */
.note-sheet {
  position: absolute;
  z-index: 2;
  inset: var(--band-h) 0 0;
  display: flex;
  flex-direction: column;
  background: var(--color-surface);
  border-top: 1px solid var(--color-border);
  transform: translateY(100%);
  visibility: hidden;
  transition:
    transform var(--ed-fold-ms) var(--ed-ease),
    visibility 0s linear var(--ed-fold-ms);
}
.note-sheet.on {
  transform: none;
  visibility: visible;
  transition: transform var(--ed-fold-ms) var(--ed-ease);
}
.sheet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--u-1) var(--pad);
}
.sheet-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0 var(--pad) var(--pad);
}
.btn-secondary:hover {
  background: var(--color-border);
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
  width: 100%;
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
