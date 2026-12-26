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
import { useClockSkin } from "../composables/useClockSkin";
import { useToasts } from "../composables/useToasts";
import type { ClockSkin } from "../lib/review/clockSkin";
import ClockSkinPicker from "../components/Review/ClockSkinPicker.vue";
import { useGroupTemplates, type InsertableGroup } from "../composables/useGroupTemplates";
import { utcIsoToLocalParts } from "../lib/timeline/aoInterval";
import { formatWeekdayShort, parseLocalDate } from "../lib/timeline/timeMath";
import { reopenPlans } from "./library/collection";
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
const groups = ref<InsertableGroup[]>([]);
const card = ref<HTMLElement>();
const planButton = ref<HTMLButtonElement>();
const skinButton = ref<HTMLButtonElement>();
const menu = ref<"plans" | "skins" | null>(null);
const { value: skin, set: setSkin } = useClockSkin();
const savingSkin = ref(false);
const { show } = useToasts();

function closeMenu(by: "pointer" | "key") {
  const opener = menu.value === "plans" ? planButton : skinButton;
  menu.value = null;
  if (by === "key") opener.value?.focus({ preventScroll: true });
}

function toggleSkins() {
  if (!savingSkin.value) menu.value = menu.value === "skins" ? null : "skins";
}

async function chooseSkin(name: ClockSkin) {
  closeMenu("key");
  if (savingSkin.value || skin.value === name) return;
  savingSkin.value = true;
  try {
    await setSkin(name);
  } catch (error) {
    show({ kind: "error", title: "Could not save clock skin", description: String(error) });
  } finally {
    savingSkin.value = false;
  }
}

const inserting = ref(false);

async function loadGroups() {
  groups.value = await useGroupTemplates().insertable();
}

async function onInsert(id: number) {
  if (inserting.value) return;
  inserting.value = true;
  menu.value = null;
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
const spaceBelow = ref(0);
const expanded = ref(reviewPosition.expanded);
const shelfHeight = ref(0);
const categoryHeight = ref(0);
const offset = ref(0);
const gap = ref(16);
const tall = computed(() => Math.max(CLOCK_STACK_HEIGHT, shelfHeight.value - categoryHeight.value - gap.value));
const travel = computed(() => tall.value - foldedHeight);
const pose = computed(() => clockLayout(tall.value - offset.value, effectiveReduce.value));
const folded = computed(() => offset.value > 24);
const foldLabel = computed(() => folded.value ? "Restore large clock" : "Show tracking calendar");

function scrolled() {
  const el = shelf.value;
  offset.value = el?.scrollTop || 0;
  // Keep only the extra space already scrolled into view below the cards.
  // A shorter inspection must not move the next date out from under the mouse.
  const cards = tracking.value?.parentElement;
  if (el && cards) {
    const below = el.getBoundingClientRect().bottom - cards.getBoundingClientRect().bottom;
    spaceBelow.value = Math.max(0, Math.min(below, el.clientHeight - foldedHeight));
  }
}

function toggleClock() {
  const el = shelf.value;
  if (el && tracking.value) {
    const top = el.scrollTop + tracking.value.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom;
    el.scrollTo({ top: folded.value ? 0 : Math.max(travel.value, top), behavior: effectiveReduce.value ? "instant" : "smooth" });
  }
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
  void loadGroups().then(() => {
    if (reopenPlans.value) {
      reopenPlans.value = false;
      if (shelf.value) shelf.value.scrollTop = 0;
      menu.value = "plans";
    }
  });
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
  menu.value = null;
  const el = shelf.value;
  if (!el || !tracking.value) return;
  // Anchor the calendar itself, as its inspection can extend beyond the viewport.
  const top = tracking.value.getBoundingClientRect().top;
  const viewingCalendar = top < el.getBoundingClientRect().bottom;
  await nextTick();
  measure();
  if (viewingCalendar) {
    await nextTick();
    if (tracking.value) el.scrollTop += tracking.value.getBoundingClientRect().top - top;
    scrolled();
  }
});
</script>

<template>
  <section class="review" :class="{ still: effectiveReduce }" :style="motionStyle" aria-label="Day review">
    <div
      ref="shelf"
      class="review-shelf panel-scroll"
      :style="{ '--minimum': foldedHeight + 'px' }"
      @scroll.passive="scrolled"
    >
      <div class="clock-slot">
        <div ref="card" class="clock-card" :style="pose">
          <div class="clock-actions">
            <button
              ref="planButton"
              type="button"
              class="icon-btn quiet insert-btn"
              data-insert-plan
              aria-label="Insert group / plan"
              title="Insert group / plan"
              aria-haspopup="dialog"
              :aria-expanded="menu === 'plans'"
              :disabled="inserting"
              @click="menu = menu === 'plans' ? null : 'plans'"
            >
              <Icon name="plan" />
            </button>
            <button
              ref="skinButton"
              type="button"
              class="icon-btn quiet skin-btn"
              data-clock-skins
              aria-label="Choose clock skin"
              title="Choose clock skin"
              aria-haspopup="dialog"
              :aria-expanded="menu === 'skins'"
              :aria-disabled="savingSkin"
              @click="toggleSkins"
            >
              <Icon name="palette" />
            </button>
          </div>
          <Teleport to="body">
            <Transition name="pop-motion" :css="!effectiveReduce">
              <InsertPlanOverlay v-if="card && menu === 'plans'" :card="card" :rows="groups"
                @pick="onInsert" @close="closeMenu" />
              <ClockSkinPicker v-else-if="card && menu === 'skins'" :card="card" :day="summary" :selected="skin"
                @pick="chooseSkin" @close="closeMenu" />
            </Transition>
          </Teleport>
          <button
            type="button"
            class="icon-btn quiet fold"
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
              <DayDial :day="summary" :skin="skin" :compact="pose['--across'] > 0.68" />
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
      <div aria-hidden="true" :style="{ height: spaceBelow + 'px' }" />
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
}

.review-cards :deep(:is(button, input, select)) {
  scroll-margin-top: calc(var(--minimum) + var(--space));
}

.clock-slot {
  position: sticky;
  top: 0;
  height: var(--minimum);
  z-index: 2;
  background: var(--color-bg);
}

.clock-card {
  position: relative;
  border-radius: var(--radius-block);
  corner-shape: var(--corner-shape);
  background: var(--color-surface);
  container-type: size;
}

/* Follow the moving bottom edge of the clock. Only its existing gap fades. */
.clock-card::after {
  content: "";
  position: absolute;
  inset: 100% 0 auto;
  height: var(--space);
  background: linear-gradient(to bottom, var(--color-bg), transparent);
  pointer-events: none;
}

.clock-actions,
.fold {
  position: absolute;
  z-index: 1;
  top: var(--u-1);
}

.clock-actions {
  left: var(--u-1);
  display: flex;
  gap: var(--gap);
}

.fold {
  right: var(--u-1);
}

.clock-actions .icon-btn {
  position: relative;
}

.icon-btn::after {
  content: "";
  position: absolute;
  inset: calc(var(--gap) / -2);
}

.icon-btn:disabled {
  opacity: 0.45;
  cursor: default;
}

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

.loading {
  margin: 0;
  color: var(--color-text-muted);
}
.still :deep(.chev-icon) {
  transition: none;
}
</style>
