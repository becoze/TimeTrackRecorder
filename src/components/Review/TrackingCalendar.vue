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
import { nameModes } from "../../lib/review/homeFilter";
import { calendarChoice, goalProgress, trackingDays, trackingOptions, type TrackingDay, type TrackingSettings, type TrackingTab } from "../../lib/review/trackingCalendar";
import { addMonths, keyDate, monthGrid, monthLabel, partsOf, spokenDate, todayIso } from "../../lib/time/datePicker";
import { MINUTES_PER_DAY } from "../../lib/timeline/timeMath";
import Chevron from "../ui/Chevron.vue";
import DeleteButton from "../ui/DeleteButton.vue";
import Icon from "../ui/Icon.vue";
import AoMark from "../ui/AoMark.vue";
import TrackingEditor from "./TrackingEditor.vue";
import TrackingDetails from "./TrackingDetails.vue";

const { activities } = useActivities();
const { flat } = useCategories();
const { effectiveReduce } = useReduceMotion();
const dateMotion = datePickerMotionCssVars();
const { now, filter, reviewPosition } = useHomeReview();
const { animateJumpToDate } = useTimelineViewport();
const { book, current, switchTab, addTab, updateTab, removeTab } = useTrackingCalendars();
const { show } = useToasts();
const tags = computed(() => trackingOptions(flat.value));
const choice = computed(() => calendarChoice(current.value, tags.value));
const { inspecting } = reviewPosition;
const today = computed(() => todayIso(now.value));
const todayText = computed(() => now.value.toLocaleDateString("en-GB", { day: "numeric", month: "short" }).replace("Sept", "Sep"));
const dateParts = computed(() => partsOf(current.value.month));
const tabBar = ref<HTMLElement | null>(null);
const panel = ref<"new" | "edit" | "saved" | "year" | null>(null);

function label(tab: TrackingTab) {
  return calendarChoice(tab, tags.value)?.label ?? "Missing tag";
}

function description(tab: TrackingTab) {
  const text = label(tab);
  if (tab.key.startsWith("topic:")) return nameModes.find(mode => mode.value === tab.mode)!.label + " · " + text;
  return tab.key.startsWith("category:") ? "Tag · " + text : text;
}

function target(tab: TrackingTab) {
  return tab.measure === "count" ? tab.countGoal : tab.goal;
}

function amount(value: number, tab = current.value) {
  if (tab.measure === "duration") return formatDuration(value);
  return value + (value === 1 ? " activity" : " activities");
}

function title(tab: TrackingTab) {
  return `${description(tab)} · ${amount(target(tab), tab)} · ${monthLabel(tab.month)}`;
}

function revealTab() {
  const bar = tabBar.value;
  const tab = bar?.querySelector<HTMLElement>("[aria-pressed=true]");
  if (!bar || !tab) return;
  if (tab.offsetLeft < bar.scrollLeft) bar.scrollLeft = tab.offsetLeft;
  else if (tab.offsetLeft + tab.offsetWidth > bar.scrollLeft + bar.clientWidth) {
    bar.scrollLeft = tab.offsetLeft + tab.offsetWidth - bar.clientWidth;
  }
}

watch([() => book.value.active, () => current.value.key], revealTab, { flush: "post" });
watch(tabBar, (bar, _, cleanup) => {
  if (!bar) return;
  const resize = new ResizeObserver(revealTab);
  resize.observe(bar);
  cleanup(() => resize.disconnect());
});

async function save(action: Promise<void>, deleted?: string) {
  panel.value = null;
  try {
    await action;
    if (deleted) showDeleted(deleted);
  } catch (error) {
    show({ kind: "error", title: "Calendar changes could not be saved", description: errorText(error) });
  }
}

function submit(values: TrackingSettings) {
  if (panel.value === "new") {
    inspecting.value = false;
    void save(addTab(values));
  } else void save(updateTab(values));
}

function dismiss() {
  if (panel.value) panel.value = null;
  else inspecting.value = false;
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
  ? trackingDays(activities.value, current.value.month, choice.value.filter, now.value, current.value.selected)
  : new Map<string, TrackingDay>());
const inspected = computed(() => days.value.get(current.value.selected ?? ""));
const goal = computed(() => target(current.value));

function measured(day?: TrackingDay) {
  return (current.value.measure === "count" ? day?.count : day?.minutes) ?? 0;
}

function inspect(iso: string) {
  inspecting.value = true;
  if (current.value.selected !== iso) void save(updateTab({ selected: iso }));
}

function goToday() {
  const month = today.value.slice(0, 7) + "-01";
  pageDirection.value = month > current.value.month ? 1 : -1;
  void save(updateTab({ month, selected: today.value }));
}

function navigate() {
  const iso = current.value.selected;
  if (!choice.value || !iso) return;
  filter.value = choice.value.filter;
  animateJumpToDate(iso, inspected.value?.first ?? MINUTES_PER_DAY / 2);
}

const grid = ref<HTMLElement | null>(null);
function moveFocus(event: KeyboardEvent, iso: string) {
  const next = keyDate(iso, event.key);
  if (!next) return;
  event.preventDefault();
  if (next.length !== 10 || next < "1000-01-01") return;
  const month = next.slice(0, 7) + "-01";
  if (current.value.month !== month) goMonth(month);
  void nextTick(() => grid.value?.querySelector<HTMLElement>(`[data-date="${next}"]`)?.focus());
}

function lapClip(progress: number, lap: number) {
  const outer = 34 + lap * 7;
  return arcClip(0, progress * MINUTES_PER_DAY, outer - 5, outer);
}
const rings = [0, 1, 2].map((i) => lapClip(1, i));
function cellStats(iso: string) {
  const stats = days.value.get(iso);
  const total = measured(stats);
  const progress = goalProgress(total, goal.value, current.value.measure);
  const laps = progress.laps.map((lap, i) => lap < 1 ? lapClip(lap, i) : rings[i]);
  const tip = `${amount(total)} · ${sharePercent(total, goal.value)}%`;
  return { stats, laps, tip, extra: progress.extra, turn: progress.turn };
}

const cells = computed(() =>
  monthGrid(current.value.month, current.value.selected ?? "", today.value).flatMap((week, row) =>
    week.flatMap(({ iso, day, today: isToday }, column) => iso && day
      ? [{ iso, day, row, column: column + 1, today: isToday, ...cellStats(iso) }] : []),
  ),
);
const weeks = computed(() => (cells.value[cells.value.length - 1]?.row ?? 0) + 1);
const selection = computed(() => cells.value.find((cell) => cell.iso === current.value.selected));
const entryDay = computed(() => selection.value ?? cells.value.find(cell => cell.today) ?? cells.value[0]);
</script>

<template>
  <section
    class="card tracking-calendar"
    aria-label="Tracking calendar"
    :class="{ still: effectiveReduce }"
    :style="[dateMotion, { '--tracking-colour': choice?.swatch ?? 'var(--color-mark)' }]"
    @keydown.esc.stop="dismiss"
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
        >{{ label(tab) }}</button>
      </div>
      <button type="button" class="icon-btn" aria-label="New calendar" title="New calendar" @click="panel = 'new'">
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
                <strong>{{ description(tab) }}</strong>
                <span>{{ amount(target(tab), tab) }} · {{ monthLabel(tab.month) }}</span>
              </button>
              <DeleteButton
                v-if="book.tabs.length > 1"
                :label="'Delete calendar ' + label(tab)"
                align="end"
                @confirm="save(removeTab(index), 'Calendar · ' + title(tab))"
              />
            </div>
          </div>

          <TrackingEditor
            v-else-if="panel === 'edit' || panel === 'new'"
            :initial="panel === 'edit' ? current : undefined"
            :tags="tags"
            @save="submit"
            @cancel="panel = null"
          />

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
            <div class="tools">
              <button type="button" class="edit" :aria-label="'Edit calendar ' + title(current)" title="Change filter or daily goal" @click="panel = 'edit'">
                <Icon name="filter" /><span>{{ amount(goal) }}</span><Icon name="pen" />
              </button>
              <button type="button" class="btn today" @click="goToday">Today · {{ todayText }}</button>
            </div>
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
              <button class="btn" type="button" @click="panel = 'edit'">Change filter</button>
            </div>
            <Transition v-else name="calendar-month" :css="!effectiveReduce">
              <div ref="grid" :key="current.month" class="days" :style="{ '--direction': pageDirection }">
                <span v-for="day in ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']" :key="day" aria-hidden="true">{{ day }}</span>
                <button
                  v-for="cell in cells"
                  :key="cell.iso"
                  type="button"
                  class="day"
                  :data-date="cell.iso"
                  :tabindex="entryDay.iso === cell.iso ? 0 : -1"
                  :aria-label="spokenDate(cell.iso) + ' · ' + cell.tip"
                  :aria-pressed="current.selected === cell.iso"
                  :aria-current="cell.today ? 'date' : undefined"
                  :style="{ gridColumn: cell.column }"
                  @click="inspect(cell.iso)"
                  @dblclick="navigate"
                  @keydown="moveFocus($event, cell.iso)"
                >
                  <span class="disc" aria-hidden="true">
                    <template v-for="(clip, i) in cell.laps" :key="i">
                      <i v-if="clip !== rings[i]" class="track" :style="{ clipPath: rings[i] }" />
                      <i :style="{ clipPath: clip }" />
                    </template>
                    <span
                      v-if="cell.stats?.doing.length"
                      class="runner"
                      :style="{ transform: 'rotate(' + cell.turn + 'turn)', '--radius': (31.5 + Math.max(0, cell.laps.length - 1) * 7) + '%' }"
                    >
                      <AoMark head kind="doing" :size="12" colour="var(--tracking-colour)" />
                    </span>
                  </span>
                  <i v-if="cell.stats?.incoming.length" class="incoming" aria-hidden="true" />
                  <i v-if="cell.stats?.outgoing.length" class="outgoing" aria-hidden="true" />
                  <b :class="{ recorded: cell.stats }">{{ cell.day }}</b>
                  <small v-if="cell.extra" aria-hidden="true">{{ cell.extra }}</small>
                  <span class="tip surface-float" :class="{ start: cell.column <= 2, end: cell.column >= 6 }" aria-hidden="true">{{ cell.tip }}</span>
                </button>
              </div>
            </Transition>
          </template>
        </div>
      </Transition>
    </div>
  </section>
  <TrackingDetails
    v-if="inspecting && choice && !panel"
    :date="current.selected"
    :label="description(current)"
    :day="inspected"
    :counting="current.measure === 'count'"
    :amount="amount(measured(inspected))"
    :value="measured(inspected)"
    :goal="goal"
    :target="amount(goal)"
    @navigate="navigate"
    @close="inspecting = false"
  />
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
  --cell-size: clamp(calc(6 * var(--unit)), round(nearest, 16cqi, var(--unit)), calc(7 * var(--unit)));
  --diameter: min(86%, calc(var(--cell-size) - var(--u-2)));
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

.tools, .tabs, .edit {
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
.still :deep(.chev-icon) { transition: none; }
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
  display: grid;
  place-items: center;
  width: calc(var(--diameter) * .52);
  aspect-ratio: 1;
  border-radius: 50%;
}
.day .recorded { font-weight: 700; color: var(--color-text); }
.day[aria-pressed=true] b {
  background: var(--color-accent);
  color: var(--color-on-accent);
  font-weight: 700;
}
.disc {
  position: absolute;
  inset: 0;
  margin: auto;
  width: var(--diameter);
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
  top: 0;
  right: 0;
  font-size: var(--size-label);
  line-height: 1;
  color: var(--color-text);
  background: var(--color-surface);
}
.day[aria-current=date]::after {
  content: "";
  position: absolute;
  bottom: 0;
  width: var(--u-2);
  height: 2px;
  background: var(--color-mark);
}
.incoming, .outgoing {
  position: absolute;
  width: calc((100% - var(--diameter)) / 2 + 1px);
  height: 2px;
  background: var(--tracking-colour);
}
.incoming { left: 0; }
.outgoing { right: 0; }
.runner {
  position: absolute;
  inset: 0;
  z-index: 3;
}
.runner .ao-mark {
  position: absolute;
  top: calc(50% - var(--radius));
  left: 50%;
  width: 36%;
  height: 36%;
  translate: -50% -50%;
  stroke: var(--color-surface);
  stroke-width: 1;
  paint-order: stroke;
}
.tracking-calendar:not(.still) .runner .ao-mark {
  animation: doing-pulse 1.6s ease-in-out infinite alternate;
}
@keyframes doing-pulse {
  to { opacity: .5; }
}
.tip {
  position: absolute;
  bottom: 100%;
  padding: var(--u-1);
  z-index: 4;
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  color: var(--color-text);
  white-space: nowrap;
  width: max-content;
  visibility: hidden;
  pointer-events: none;
}
.tip.start { left: 0; }
.tip.end { right: 0; }
.day:hover .tip, .day:focus-visible .tip { visibility: visible; }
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
.saved span {
  color: var(--color-text-muted);
  font-size: var(--size-label);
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
.tracking-calendar .btn {
  padding: 0 var(--u-1);
  background: var(--color-bg);
  align-self: flex-start;
  height: var(--u-4);
}
.today { white-space: nowrap; font-weight: 700; }
.edit span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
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
    --cell-size: calc(6 * var(--unit));
    --weekday-height: var(--u-2);
  }
}
@media (max-height: 680px) {
  .tracking-calendar {
    min-height: calc(36 * var(--unit));
    padding-block: var(--u-1);
  }
  .day b { font-size: var(--size-label); }
}
</style>
