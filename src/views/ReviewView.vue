<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useActivities } from "../composables/useActivities";
import { useHomeReview } from "../composables/useHomeReview";
import { useReviewDayMotion } from "../composables/useReviewDayMotion";
import { editorMotionCssVars } from "../lib/motion/editorMotion";
import { CLOCK_MIN_HEIGHT as foldedHeight, CLOCK_STACK_HEIGHT, clockLayout } from "../lib/motion/reviewClock";
import { useReduceMotion } from "../composables/useReduceMotion";
import { useTimelineViewport } from "../composables/useTimelineViewport";
import { usePlans } from "../composables/usePlans";
import { useGroupTemplates } from "../composables/useGroupTemplates";
import { utcIsoToLocalParts } from "../lib/timeline/aoInterval";
import { formatWeekdayShort, parseLocalDate } from "../lib/timeline/timeMath";
import InsertPlanOverlay from "../components/Editor/InsertPlanOverlay.vue";
import CategoryBreakdown from "../components/Review/CategoryBreakdown.vue";
import DayDial from "../components/Review/DayDial.vue";
import TrackingCalendar from "../components/Review/TrackingCalendar.vue";
import Chevron from "../components/ui/Chevron.vue";
import Icon from "../components/ui/Icon.vue";

const { loading } = useActivities();
const { insertGroup } = usePlans();
const { summary, focusedDate, select, hovered, reviewPosition } = useHomeReview();
const { openCalendar, animateJumpToDate } = useTimelineViewport();
const { effectiveReduce } = useReduceMotion();
const date = computed(() => parseLocalDate(focusedDate.value));
// Australian and British English return "Sept" for the short form.
const month = computed(() => date.value.toLocaleDateString(undefined, { month: "short" }).replace(/^Sept$/i, "Sep"));

const transitionName = useReviewDayMotion(focusedDate);
const motionStyle = computed(() => editorMotionCssVars(effectiveReduce.value));
const groups = ref<{ id: number; name: string; span: string }[]>([]);
const insertOpen = ref(false);
const inserting = ref(false);

async function loadGroups() {
  groups.value = await useGroupTemplates().insertable();
}

async function onInsert(id: number) {
  if (inserting.value) return;
  inserting.value = true;
  insertOpen.value = false;
  try {
    const ao = await insertGroup(id);
    const parts = utcIsoToLocalParts(ao.start_at);
    animateJumpToDate(parts.date, parts.minutes);
    await select(ao.id);
  } catch (e) {
    // Nothing was selected, so there is no editor to show it in (as for a failed create).
    console.error("Insert group failed", e);
  } finally {
    inserting.value = false;
  }
}

const shelf = ref<HTMLElement>();
const categories = ref<HTMLElement>();
const tracking = ref<HTMLElement>();
const expanded = ref(reviewPosition.expanded);
const shelfHeight = ref(0);
const categoryHeight = ref(0);
const offset = ref(0);
const gap = ref(16);
const tall = computed(() => Math.max(CLOCK_STACK_HEIGHT, shelfHeight.value - categoryHeight.value - gap.value));
const travel = computed(() => tall.value - foldedHeight);
const folded = computed(() => offset.value > 24);
const foldLabel = computed(() => folded.value ? "Restore large clock" : "Show tracking calendar");

function scrolled() {
  offset.value = shelf.value?.scrollTop || 0;
}

function toggleClock() {
  const el = shelf.value;
  if (el) el.scrollTo({ top: folded.value ? 0 : el.scrollHeight, behavior: effectiveReduce.value ? "instant" : "smooth" });
}

// The clock has a constant-height sticky slot. Each pixel of scroll uncovers the
// cards beneath it until only the small clock remains. Its size never feeds back
// into the scroll range, including when the categories change height.
function measure() {
  if (!shelf.value || !categories.value) return;
  const priorTravel = travel.value;
  const keepFolded = offset.value >= priorTravel - 1;
  shelfHeight.value = shelf.value.clientHeight;
  categoryHeight.value = categories.value.offsetHeight;
  gap.value = parseFloat(getComputedStyle(categories.value).marginTop);
  // Keep the compact clock and the category heading still as details unfold.
  if (keepFolded && priorTravel !== travel.value) {
    const top = travel.value + Math.max(0, offset.value - priorTravel);
    offset.value = top;
    void nextTick(() => {
      if (shelf.value) shelf.value.scrollTop = top;
    });
  } else scrolled();
}

let resize: ResizeObserver;
onMounted(async () => {
  void loadGroups();
  resize = new ResizeObserver(measure);
  resize.observe(shelf.value!);
  resize.observe(categories.value!);
  measure();
  // The editor temporarily takes this pane. Restore the calendar after sizing the cards.
  await nextTick();
  if (shelf.value) {
    shelf.value.scrollTop = reviewPosition.atEnd ? shelf.value.scrollHeight : reviewPosition.offset;
    scrolled();
  }
});

onBeforeUnmount(() => {
  const el = shelf.value;
  if (el) {
    reviewPosition.expanded = expanded.value;
    reviewPosition.offset = el.scrollTop;
    reviewPosition.atEnd = el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
  }
  resize.disconnect();
  hovered.value = null;
});

watch(focusedDate, async () => {
  insertOpen.value = false;
  const el = shelf.value;
  if (!el || !tracking.value) return;
  // The calendar is last. Keep even a partly visible row under the pointer
  // when the new day's categories change height and the clock is remeasured.
  const below = el.scrollHeight - el.clientHeight - el.scrollTop;
  const viewingCalendar = below < tracking.value.offsetHeight;
  await nextTick();
  measure();
  if (viewingCalendar) {
    await nextTick();
    el.scrollTop = el.scrollHeight - el.clientHeight - below;
    scrolled();
  }
});
</script>

<template>
  <section class="review" :class="{ still: effectiveReduce }" :style="motionStyle" aria-label="Day review">
    <div
      ref="shelf"
      class="review-shelf"
      :style="{ '--minimum': foldedHeight + 'px' }"
      @scroll.passive="scrolled"
    >
      <div class="clock-slot">
        <div class="clock-card" :style="clockLayout(tall - offset, effectiveReduce)">
          <div class="insert-wrap" data-insert-plan>
            <button
              type="button"
              class="icon-btn insert-btn"
              title="Insert group / plan"
              :aria-expanded="insertOpen"
              :disabled="groups.length === 0 || inserting"
              @click="insertOpen = !insertOpen"
            >
              <Icon name="plus" /><span>Insert group / plan</span>
            </button>
            <Transition name="pop-motion" :css="!effectiveReduce">
              <InsertPlanOverlay
                v-if="insertOpen"
                :rows="groups"
                @pick="onInsert"
                @close="insertOpen = false"
              />
            </Transition>
          </div>
          <button
            type="button"
            class="icon-btn fold"
            :aria-label="foldLabel"
            :title="foldLabel"
            :aria-expanded="folded"
            @click="toggleClock"
          >
            <Chevron :dir="folded ? 'up' : 'down'" />
          </button>
          <Transition :name="transitionName" :css="!effectiveReduce" @before-leave="(el: Element) => el.setAttribute('inert', '')">
            <div :key="focusedDate" class="review-day">
              <button
                type="button"
                class="day-name"
                :title="'Choose a day · ' + focusedDate"
                :aria-label="'Choose a day · ' + focusedDate"
                aria-haspopup="dialog"
                @click="openCalendar"
              >
                {{ formatWeekdayShort(focusedDate) }}
                <strong>{{ date.getDate() }}</strong>
                {{ month }}
              </button>
              <DayDial :day="summary" />
            </div>
          </Transition>
        </div>
      </div>
      <div aria-hidden="true" :style="{ height: travel + 'px' }" />
      <div class="review-cards">
        <div ref="categories" class="categories">
          <p v-if="loading" class="loading">Loading…</p>
          <Transition v-else :name="transitionName" :css="!effectiveReduce" @before-leave="(el: Element) => el.setAttribute('inert', '')">
            <CategoryBreakdown :key="focusedDate" v-model:expanded="expanded" :day="summary" />
          </Transition>
        </div>
        <div ref="tracking" class="tracking">
          <TrackingCalendar />
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped src="../styles/shared/icon-button.css"></style>
<style scoped src="../styles/shared/review-day.css"></style>
<style scoped src="../styles/shared/pop-motion.css"></style>
<style scoped>
.review {
  --space: var(--side-gap, var(--u-2));
  padding: var(--space) var(--space) var(--space) var(--gap);
  background: var(--color-bg);
}

.review-shelf {
  height: 100%;
  overflow-y: auto;
  overflow-x: hidden;
  overflow-anchor: none;
  scrollbar-width: none;
  scroll-padding-top: calc(var(--minimum) + var(--space));
}

.clock-slot {
  position: sticky;
  top: 0;
  height: var(--minimum);
  z-index: 2;
}

.clock-slot::before {
  content: "";
  position: absolute;
  inset: 0 0 calc(-1 * var(--space));
  background: var(--color-bg);
}

.clock-card {
  position: relative;
  border-radius: var(--radius-block);
  corner-shape: var(--corner-shape);
  background: var(--color-surface);
  container-type: size;
}

.insert-wrap,
.fold {
  position: absolute;
  z-index: 1;
  top: var(--u-1);
}

.insert-wrap {
  left: var(--u-1);
}

.fold {
  right: var(--u-1);
}

.insert-btn span {
  position: absolute;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

.insert-wrap :deep(.list-pop) {
  max-width: calc(100cqw - var(--u-2));
  transform-origin: var(--pop-origin, top left);
}

.icon-btn {
  width: var(--u-4);
  height: var(--u-4);
  background: transparent;
  color: var(--color-text-muted);
}

.icon-btn:disabled {
  opacity: 0.45;
  cursor: default;
}

.icon-btn:enabled:hover,
.day-name:hover {
  background: var(--color-bg);
}

.review-day {
  /* Keep both centres tied to the card, independent of the calendar's scroll height. */
  --dial-small: min(30cqw, var(--minimum) * 0.84);
  --dial-large: min(83cqw, 70cqh, 312px);
  --dial: calc((1 - var(--across)) * var(--dial-large) + var(--across) * var(--dial-small));
  --space-above: clamp(var(--u-2), 6cqh, var(--u-4));
  --size-date: calc(var(--size-body) + (var(--size-label) - var(--size-body)) * var(--across));
  --size-day: calc(var(--size-title) + (var(--size-section) - var(--size-title)) * var(--across));
  /* Both dates share one slot, including when a second pick interrupts a fade. */
  position: absolute;
  inset: 0;
}

.day-name,
.day-dial {
  position: absolute;
  left: 50%;
  top: 50%;
}

.day-name {
  translate: calc(-50% - var(--across) * (var(--dial-small) + var(--gap)) / 2)
    calc(-50% - var(--stack) * (var(--dial) + var(--space-above)) / 2);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  white-space: nowrap;
  width: max-content;
  gap: calc(var(--u-1) - (var(--u-1) - 3px) * var(--across));
  padding: 0 calc(var(--u-1) * (1 - var(--across)));
  height: var(--u-4);
  font-size: var(--size-date);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  letter-spacing: var(--tracking-label);
  text-transform: uppercase;
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  color: var(--color-text-muted);
  background: transparent;
  cursor: pointer;
}

.day-name strong {
  font-size: var(--size-day);
  letter-spacing: normal;
  color: var(--color-text);
}

.day-dial {
  width: var(--dial);
  translate: calc(-50% + var(--across) * 6 * var(--unit))
    calc(-50% + var(--stack) * (var(--u-4) + var(--space-above)) / 2);
}

/* Spare room belongs above the calendar so a shorter day leaves the dates
   under the pointer. Long lists still scroll behind the folded clock. */
.review-cards {
  display: flex;
  flex-direction: column;
  gap: var(--space);
  min-height: calc(100% - var(--minimum));
}

.categories,
.tracking {
  position: relative;
  flex: none;
}

.categories {
  margin-top: var(--space);
}

.tracking {
  margin-top: auto;
}

.loading {
  margin: 0;
  color: var(--color-text-muted);
}
.still :deep(.chev-icon) {
  transition: none;
}
</style>
