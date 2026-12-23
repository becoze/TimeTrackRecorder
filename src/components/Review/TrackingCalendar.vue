<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { useActivities } from "../../composables/useActivities";
import { useCategories } from "../../composables/useCategories";
import { useHomeReview } from "../../composables/useHomeReview";
import { useReduceMotion } from "../../composables/useReduceMotion";
import { useTimelineViewport } from "../../composables/useTimelineViewport";
import { useTrackingCalendars } from "../../composables/useTrackingCalendars";
import { showDeleted } from "../../composables/deleteToast";
import { errorText } from "../../composables/listStore";
import { useToasts } from "../../composables/useToasts";
import { datePickerMotionCssVars } from "../../lib/motion/pickerMotion";
import { arcClip } from "../../lib/review/dayDial";
import { formatDuration, sharePercent } from "../../lib/review/daySummary";
import { goalLaps, trackingDays, trackingOptions, type TrackingTab } from "../../lib/review/trackingCalendar";
import { addMonths, monthGrid, monthLabel, partsOf, spokenDate, todayIso } from "../../lib/time/datePicker";
import { MINUTES_PER_DAY } from "../../lib/timeline/timeMath";
import Chevron from "../ui/Chevron.vue";
import DeleteButton from "../ui/DeleteButton.vue";
import Icon from "../ui/Icon.vue";
import ListPicker from "../ui/ListPicker.vue";

const { activities } = useActivities();
const { flat } = useCategories();
const { effectiveReduce } = useReduceMotion();
const dateMotion = datePickerMotionCssVars();
const { now, filter } = useHomeReview();
const { animateJumpToDate } = useTimelineViewport();
const { book, current, switchTab, addTab, updateTab, removeTab } = useTrackingCalendars();
const { show } = useToasts();
const options = computed(() => trackingOptions(flat.value, activities.value));
const byKey = computed(() => new Map(options.value.map((option) => [option.key, option])));
const choice = computed(() => byKey.value.get(current.value.key));
const dateParts = computed(() => partsOf(current.value.month));
const tabBar = ref<HTMLElement | null>(null);
const panel = ref<"new" | "edit" | "saved" | "year" | null>(null);

function label(key: string) {
  return byKey.value.get(key)?.label ?? (key.startsWith("topic:") ? key.slice(6) || "Untitled" : "Missing category");
}

function title(tab: TrackingTab) {
  return `${label(tab.key)} · ${formatDuration(tab.goal)} · ${monthLabel(tab.month)}`;
}

watch([() => book.value.active, tabBar], () => {
  const bar = tabBar.value;
  const tab = bar?.querySelector<HTMLElement>("[aria-pressed=true]");
  if (!bar || !tab) return;
  if (tab.offsetLeft < bar.scrollLeft) bar.scrollLeft = tab.offsetLeft;
  else if (tab.offsetLeft + tab.offsetWidth > bar.scrollLeft + bar.clientWidth) {
    bar.scrollLeft = tab.offsetLeft + tab.offsetWidth - bar.clientWidth;
  }
}, { flush: "post" });

async function save(action: Promise<void>, deleted?: string) {
  panel.value = null;
  try {
    await action;
    if (deleted) showDeleted(deleted);
  } catch (error) {
    show({ kind: "error", title: "Calendar changes could not be saved", description: errorText(error) });
  }
}

const key = ref("all");
const hours = ref(0);
const minutes = ref(0);
const goal = computed(() => hours.value * 60 + minutes.value);
const validGoal = computed(() => Number.isInteger(goal.value) && goal.value > 0 && goal.value <= MINUTES_PER_DAY);

function edit(adding: boolean) {
  const tab = current.value;
  key.value = adding ? "all" : tab.key;
  hours.value = adding ? 1 : Math.floor(tab.goal / 60);
  minutes.value = adding ? 0 : tab.goal % 60;
  panel.value = adding ? "new" : "edit";
}

function submit() {
  if (!validGoal.value || !byKey.value.has(key.value)) return;
  const values = { key: key.value, goal: goal.value };
  void save(panel.value === "new" ? addTab(values.key, values.goal) : updateTab(values));
}

const year = ref(0);
const monthNames = Array.from({ length: 12 }, (_, i) =>
  new Date(2000, i, 1).toLocaleDateString("en-US", { month: "short" }),
);
const yearOk = computed(() => Number.isInteger(year.value) && year.value >= 1000 && year.value <= 9999);
function pickYear() {
  year.value = dateParts.value.y;
  panel.value = "year";
  void nextTick(() => yearBox.value?.select());
}
const yearBox = ref<HTMLInputElement | null>(null);

const pageDirection = ref(1);
function goMonth(month: string) {
  pageDirection.value = month > current.value.month ? 1 : -1;
  void save(updateTab({ month }));
}

const days = computed(() => choice.value
  ? trackingDays(activities.value, current.value.month, choice.value.filter, now.value)
  : new Map<string, { minutes: number; first: number }>());

function pickDay(iso: string) {
  if (!choice.value) return;
  const first = days.value.get(iso)?.first;
  filter.value = choice.value.filter;
  animateJumpToDate(iso, first ?? MINUTES_PER_DAY / 2);
  void save(updateTab({ selected: iso }));
}

function lapClip(progress: number, lap: number) {
  const outer = 34 + lap * 7;
  return arcClip(0, progress * MINUTES_PER_DAY, outer - 5, outer);
}
const rings = [0, 1, 2].map((i) => lapClip(1, i));
const cells = computed(() => {
  const tab = current.value;
  return monthGrid(tab.month, tab.selected ?? "", todayIso(now.value)).flatMap((week, row) =>
    week.flatMap((cell, column) => {
      const { iso, day } = cell;
      if (!iso || !day) return [];
      const stats = days.value.get(iso);
      const total = stats?.minutes ?? 0;
      const laps = goalLaps(total, tab.goal).map((lap, i) => lap < 1 ? lapClip(lap, i) : rings[i]);
      const progress = stats
        ? `${formatDuration(total)} of ${formatDuration(tab.goal)} · ${sharePercent(total, tab.goal)}%`
        : "No matches";
      const tip = `${spokenDate(iso)} · ${label(tab.key)} · ${progress}`;
      const count = total > tab.goal * 3 ? Math.floor(total / tab.goal) : null;
      return [{ iso, day, row, column: column + 1, laps, count, tip, today: cell.today }];
    }),
  );
});

const weeks = computed(() => (cells.value[cells.value.length - 1]?.row ?? 0) + 1);
const selection = computed(() => cells.value.find((cell) => cell.iso === current.value.selected));
</script>

<template>
  <section
    class="card tracking-calendar"
    aria-label="Tracking calendar"
    :class="{ still: effectiveReduce }"
    :style="[dateMotion, { '--tracking-colour': choice?.swatch ?? 'var(--color-mark)' }]"
    @keydown.esc="panel = null"
  >
    <div class="tools">
      <div ref="tabBar" class="tabs" role="group" aria-label="Saved calendars">
        <button
          v-for="(tab, index) in book.tabs"
          :key="index"
          type="button"
          :title="title(tab)"
          :aria-label="title(tab)"
          :aria-pressed="index === book.active"
          @click="save(switchTab(index))"
        >{{ label(tab.key) }}</button>
      </div>
      <button type="button" class="icon-btn" aria-label="New calendar" title="New calendar" @click="edit(true)">
        <Icon name="plus" />
      </button>
      <button
        type="button"
        class="icon-btn"
        aria-label="All calendars"
        title="All calendars"
        :aria-expanded="panel === 'saved'"
        @click="panel = panel === 'saved' ? null : 'saved'"
      >
        <Chevron :dir="panel === 'saved' ? 'up' : 'down'" />
      </button>
    </div>

    <div class="pages" :style="{ '--weeks': weeks }">
      <Transition name="info-pane" :css="!effectiveReduce" @before-leave="(el: Element) => el.setAttribute('inert', '')">
        <div :key="panel ?? book.active" class="calendar-page">
          <div v-if="panel === 'saved'" class="saved">
            <div v-for="(tab, index) in book.tabs" :key="index" class="tools">
              <button type="button" :title="title(tab)" :aria-pressed="index === book.active" @click="save(switchTab(index))">
                <strong>{{ label(tab.key) }}</strong>
                <span>{{ formatDuration(tab.goal) }} · {{ monthLabel(tab.month) }}</span>
              </button>
              <DeleteButton
                v-if="book.tabs.length > 1"
                :label="'Delete calendar ' + label(tab.key)"
                align="end"
                @confirm="save(removeTab(index), 'Calendar · ' + title(tab))"
              />
            </div>
          </div>

          <form v-else-if="panel === 'edit' || panel === 'new'" class="editor" @submit.prevent="submit">
            <strong>{{ panel === "new" ? "New calendar" : "Edit calendar" }}</strong>
            <span>Category or activity</span>
            <ListPicker label="Category or activity" :options="options" :prompt="label(key)" @pick="key = $event" />
            <span>Daily goal</span>
            <div class="duration">
              <label><input v-model.number="hours" type="number" required min="0" max="24" />hours</label>
              <label><input v-model.number="minutes" type="number" required min="0" max="59" />min</label>
            </div>
            <small v-if="!validGoal">Choose 1 minute to 24 hours.</small>
            <div class="tools">
              <button type="button" class="btn" @click="panel = null">Cancel</button>
              <button type="submit" class="btn primary" :disabled="!validGoal || !byKey.has(key)">
                {{ panel === "new" ? "Add calendar" : "Save" }}
              </button>
            </div>
          </form>

          <template v-else-if="panel === 'year'">
            <div class="tools year">
              <button type="button" class="icon-btn" title="Previous year" aria-label="Previous year" :disabled="year <= 1000" @click="year--">
                <Chevron dir="left" />
              </button>
              <input ref="yearBox" v-model.number="year" type="number" min="1000" max="9999" aria-label="Year" />
              <button type="button" class="icon-btn" title="Next year" aria-label="Next year" :disabled="year >= 9999" @click="year++">
                <Chevron dir="right" />
              </button>
            </div>
            <div class="months">
              <button
                v-for="(month, index) in monthNames"
                :key="month"
                type="button"
                :disabled="!yearOk"
                :aria-pressed="dateParts.y === year && dateParts.m === index + 1"
                @click="goMonth(year + '-' + String(index + 1).padStart(2, '0') + '-01')"
              >{{ month }}</button>
            </div>
            <button type="button" class="btn" @click="panel = null">Cancel</button>
          </template>

          <template v-else>
            <button type="button" class="edit" :aria-label="'Edit calendar ' + title(current)" title="Change activity or daily goal" @click="edit(false)">
              <Icon name="filter" />{{ formatDuration(current.goal) }}<Icon name="pen" />
            </button>
            <div class="tools month">
              <button type="button" class="icon-btn" title="Previous month" aria-label="Previous month" :disabled="current.month === '1000-01-01'" @click="goMonth(addMonths(current.month, -1))">
                <Chevron dir="left" />
              </button>
              <button type="button" class="month-label" title="Choose month and year" @click="pickYear">{{ monthLabel(current.month) }}</button>
              <button type="button" class="icon-btn" title="Next month" aria-label="Next month" :disabled="current.month === '9999-12-01'" @click="goMonth(addMonths(current.month, 1))">
                <Chevron dir="right" />
              </button>
            </div>
            <div v-if="!choice" class="unavailable">
              <p>Filter unavailable</p>
              <button class="btn" type="button" @click="edit(false)">Change filter</button>
            </div>
            <Transition v-else name="calendar-month" :css="!effectiveReduce">
              <div :key="current.month" class="days" :style="{ '--direction': pageDirection }">
                <div
                  v-if="selection"
                  class="day-mark"
                  aria-hidden="true"
                  :style="{ '--column': selection.column - 1, '--row': selection.row }"
                />
                <span v-for="day in ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']" :key="day" aria-hidden="true">{{ day }}</span>
                <button
                  v-for="cell in cells"
                  :key="cell.iso"
                  type="button"
                  class="day"
                  :title="cell.tip"
                  :aria-label="cell.tip"
                  :aria-pressed="current.selected === cell.iso"
                  :aria-current="cell.today ? 'date' : undefined"
                  :style="{ gridColumn: cell.column }"
                  @click="pickDay(cell.iso)"
                >
                  <span class="disc" aria-hidden="true">
                    <template v-for="(clip, i) in cell.laps" :key="i">
                      <i v-if="clip !== rings[i]" class="track" :style="{ clipPath: rings[i] }" />
                      <i :style="{ clipPath: clip }" />
                    </template>
                  </span>
                  <b :class="{ recorded: cell.laps.length }">{{ cell.day }}</b>
                  <small v-if="cell.count" aria-hidden="true">{{ cell.count }}&times;</small>
                </button>
              </div>
            </Transition>
          </template>
        </div>
      </Transition>
    </div>
  </section>
</template>

<style scoped src="../../styles/shared/card.css"></style>
<style scoped src="../../styles/shared/buttons.css"></style>
<style scoped src="../../styles/shared/icon-button.css"></style>
<style scoped>
.tracking-calendar {
  width: 100%;
  margin: 0;
  min-width: 0;
  min-height: calc(40 * var(--unit));
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  gap: var(--u-1);
  font-variant-numeric: tabular-nums;
}

/* The tabs stay put. Reserve the visible month's space even when the form is shorter,
   so the scroll position at the bottom of Review survives opening and closing it. */
.pages {
  --cell-size: clamp(var(--u-4), 14cqi, calc(6 * var(--unit)));
  --weekday-height: var(--u-3);
  --row-height: var(--u-4);
  min-height: calc(2 * (var(--row-height) + var(--u-1)) + var(--weekday-height) + var(--weeks) * var(--cell-size));
  display: grid;
  grid-template-columns: minmax(0, 1fr);
}
.calendar-page {
  grid-area: 1 / 1;
  align-self: start;
  display: flex;
  flex-direction: column;
  gap: var(--u-1);
}
/* SplitPane supplies the info-pane transition. Only the incoming page slides. */
.calendar-page.info-pane-leave-active {
  --info-travel: 0px;
}

.tools, .tabs, .edit, .duration, .duration label {
  display: flex;
  align-items: center;
  gap: var(--u-1);
  min-width: 0;
}

.tools { justify-content: space-between; }
.tracking-calendar button {
  color: var(--color-text);
  cursor: pointer;
  background: transparent;
  padding: 0;
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
}
.tracking-calendar button:hover { background: var(--color-bg); }
.tracking-calendar button:disabled { cursor: default; opacity: 0.45; }
.tracking-calendar .icon-btn {
  width: var(--u-4);
  height: var(--u-4);
  flex-shrink: 0;
  color: var(--color-text-muted);
}

.tabs {
  position: relative;
  flex: 1;
  overflow-x: auto;
  scrollbar-width: none;
}
.tabs button {
  flex: none;
  max-width: 100%;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  height: var(--u-4);
  padding-inline: var(--unit);
  color: var(--color-text-muted);
  outline-offset: -2px;
  border-radius: 0;
  border-bottom: 2px solid transparent;
}
.tabs [aria-pressed=true] {
  color: var(--color-text);
  border-color: var(--tracking-colour);
  font-weight: 700;
}
.tracking-calendar .edit {
  align-self: flex-start;
  height: var(--row-height);
  padding-inline: var(--u-1);
}
.edit .icon { color: var(--color-text-muted); }
.month-label {
  font-weight: 700;
  height: var(--row-height);
}
.days {
  position: relative;
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  grid-auto-rows: var(--cell-size);
  grid-template-rows: var(--weekday-height);
  text-align: center;
  font-size: var(--size-label);
  color: var(--color-text-muted);
}
.days > span { align-self: center; }
.calendar-month-enter-active {
  transition: transform var(--dp-page-ms) var(--dp-page-ease), opacity var(--dp-page-ms) var(--dp-page-ease);
}
.calendar-month-enter-from {
  transform: translateX(calc(var(--direction) * var(--u-2)));
  opacity: 0;
}
.calendar-month-leave-active { display: none; }
.day-mark {
  position: absolute;
  z-index: 1;
  top: var(--weekday-height);
  left: 0;
  width: calc(100% / 7);
  height: var(--cell-size);
  display: grid;
  place-items: center;
  pointer-events: none;
  transform: translate(calc(var(--column) * 100%), calc(var(--row) * 100%));
  transition: transform var(--dp-slide-ms) var(--dp-slide-ease);
}
.day-mark::before {
  content: "";
  background: var(--color-accent);
}
.still .day-mark, .still :deep(.chev-icon) { transition: none; }
.tracking-calendar .day {
  position: relative;
  display: grid;
  place-items: center;
  outline-offset: -2px;
  color: var(--color-text-muted);
}
.day b {
  position: relative;
  z-index: 2;
  font-weight: 400;
}
.day b, .day-mark::before {
  display: grid;
  place-items: center;
  width: min(55%, calc(var(--cell-size) * .54), var(--u-3));
  aspect-ratio: 1;
  border-radius: 50%;
}
.day .recorded { font-weight: 700; color: var(--color-text); }
.day[aria-pressed=true] b {
  color: var(--color-on-accent);
  font-weight: 700;
}
.disc {
  position: absolute;
  inset: 0;
  margin: auto;
  width: min(100%, var(--cell-size));
  aspect-ratio: 1;
  pointer-events: none;
}
.disc i {
  position: absolute;
  inset: 0;
  background-color: var(--tracking-colour);
}
.disc .track { opacity: .16; }
.day small {
  position: absolute;
  top: -2px;
  right: 0;
  font-size: var(--size-label);
  line-height: 1;
  color: var(--color-text);
  background: var(--color-surface);
}
.saved {
  max-height: calc(32 * var(--unit));
  overflow-y: auto;
  scrollbar-width: thin;
}
.saved .tools > button {
  min-width: 0;
  flex: 1;
  padding: var(--u-1);
  text-align: left;
  outline-offset: -2px;
}
.saved [aria-pressed=true] { background: var(--color-bg); }
.saved strong, .saved span {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.saved span, .editor > span, .duration label {
  color: var(--color-text-muted);
  font-size: var(--size-label);
}
.editor {
  display: grid;
  gap: var(--u-1);
  grid-template-columns: minmax(0, 1fr);
}
input {
  width: 100%;
  min-width: 0;
  background: var(--color-bg);
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  height: var(--u-4);
  padding: var(--u-1);
  font-size: var(--size-body);
  color: var(--color-text);
  font-variant-numeric: tabular-nums;
}
.duration label { flex: 1; }
.tracking-calendar .btn {
  padding: 0 var(--u-1);
  background: var(--color-bg);
  align-self: flex-start;
  height: var(--u-4);
}
.tracking-calendar .primary { color: var(--color-on-accent); background: var(--color-accent); }
.editor .tools { margin-top: var(--u-1); }
.year input { text-align: center; }
.months {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  grid-auto-rows: var(--u-4);
  gap: var(--u-1);
}
.months [aria-pressed=true] { font-weight: 700; background: var(--color-bg); }
@container (min-width: 280px) {
  .day b { font-size: var(--size-body); }
}
@media (max-height: 840px) {
  .tracking-calendar .icon-btn,
  .tabs button {
    height: var(--u-3);
  }
  .pages {
    --row-height: var(--u-3);
    --cell-size: clamp(var(--u-4), 14cqi, calc(5 * var(--unit)));
    --weekday-height: var(--u-2);
  }
}
@media (max-height: 680px) {
  .tracking-calendar {
    min-height: calc(36 * var(--unit));
    padding-block: var(--u-1);
  }
  .pages { --cell-size: var(--u-4); }
  .day b { font-size: var(--size-label); }
}
</style>
