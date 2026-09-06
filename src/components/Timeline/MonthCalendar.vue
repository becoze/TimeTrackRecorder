<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import Chevron from "../ui/Chevron.vue";
import {
  formatLocalDate,
  parseLocalDate,
  todayLocal,
} from "../../lib/timeline/timeMath";

const props = defineProps<{
  modelValue: string; // YYYY-MM-DD selected / focused
  open: boolean;
  /** `below` = under anchor (default). `rail` = left of rail control, above baseline. */
  placement?: "below" | "rail";
}>();

const emit = defineEmits<{
  "update:open": [value: boolean];
  select: [isoDate: string];
}>();

const viewYear = ref(2026);
const viewMonth = ref(0); // 0-based

watch(
  () => [props.open, props.modelValue] as const,
  ([isOpen]) => {
    if (!isOpen) return;
    const d = parseLocalDate(props.modelValue);
    viewYear.value = d.getFullYear();
    viewMonth.value = d.getMonth();
  },
  { immediate: true },
);

const monthTitle = computed(() => {
  const d = new Date(viewYear.value, viewMonth.value, 1);
  return d.toLocaleDateString(undefined, { month: "long" });
});

/** Monday-first week cells covering the visible month grid. */
const cells = computed(() => {
  const first = new Date(viewYear.value, viewMonth.value, 1);
  // JS: 0=Sun … 6=Sat → Monday-first offset
  const mondayOffset = (first.getDay() + 6) % 7;
  const start = new Date(first);
  start.setDate(1 - mondayOffset);

  const out: {
    iso: string;
    day: number;
    inMonth: boolean;
    isToday: boolean;
    isSelected: boolean;
  }[] = [];

  const today = todayLocal();
  for (let i = 0; i < 42; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const iso = formatLocalDate(d);
    out.push({
      iso,
      day: d.getDate(),
      inMonth: d.getMonth() === viewMonth.value,
      isToday: iso === today,
      isSelected: iso === props.modelValue,
    });
  }
  return out;
});

function prevMonth() {
  if (viewMonth.value === 0) {
    viewMonth.value = 11;
    viewYear.value -= 1;
  } else {
    viewMonth.value -= 1;
  }
}

function nextMonth() {
  if (viewMonth.value === 11) {
    viewMonth.value = 0;
    viewYear.value += 1;
  } else {
    viewMonth.value += 1;
  }
}

function onSelect(iso: string) {
  emit("select", iso);
  emit("update:open", false);
}

function close() {
  emit("update:open", false);
}

function onDocPointerDown(e: PointerEvent) {
  if (!props.open) return;
  const root = rootEl.value;
  if (root && !root.contains(e.target as Node)) {
    close();
  }
}

function onKey(e: KeyboardEvent) {
  if (!props.open) return;
  if (e.key === "Escape") {
    e.preventDefault();
    close();
  }
}

const rootEl = ref<HTMLElement | null>(null);

onMounted(() => {
  document.addEventListener("pointerdown", onDocPointerDown, true);
  document.addEventListener("keydown", onKey);
});

onUnmounted(() => {
  document.removeEventListener("pointerdown", onDocPointerDown, true);
  document.removeEventListener("keydown", onKey);
});
</script>

<template>
  <div
    v-if="open"
    ref="rootEl"
    class="cal"
    :class="{ 'cal--rail': placement === 'rail' }"
    role="dialog"
    aria-label="Choose date"
  >
    <div class="cal-header">
      <button type="button" class="cal-month-btn" :title="monthTitle">
        <span class="cal-month-name">{{ monthTitle }}</span>
        <span class="cal-chevron" aria-hidden="true">
          <Chevron dir="down" />
        </span>
      </button>
      <div class="cal-nav">
        <button
          type="button"
          class="cal-icon-btn"
          title="Previous month"
          @click="prevMonth"
        >
          ‹
        </button>
        <button
          type="button"
          class="cal-icon-btn"
          title="Next month"
          @click="nextMonth"
        >
          ›
        </button>
      </div>
    </div>

    <div class="cal-weekdays" aria-hidden="true">
      <span>M</span><span>T</span><span>W</span><span>T</span>
      <span>F</span><span>S</span><span>S</span>
    </div>

    <div class="cal-grid">
      <button
        v-for="cell in cells"
        :key="cell.iso"
        type="button"
        class="cal-day"
        :class="{
          'is-out': !cell.inMonth,
          'is-today': cell.isToday && !cell.isSelected,
          'is-selected': cell.isSelected,
        }"
        :aria-label="cell.iso"
        :aria-current="cell.isToday ? 'date' : undefined"
        :aria-pressed="cell.isSelected"
        @click="onSelect(cell.iso)"
      >
        {{ cell.day }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.cal {
  position: absolute;
  top: calc(100% + 6px);
  left: 50%;
  transform: translateX(-50%);
  z-index: 40;
  width: 280px;
  padding: 12px 12px 14px;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  box-shadow:
    0 8px 24px rgba(26, 29, 36, 0.12),
    0 2px 6px rgba(26, 29, 36, 0.06);
}

.cal--rail {
  top: auto;
  bottom: 0;
  left: auto;
  right: calc(100% + 8px);
  transform: none;
}

.cal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
  padding: 0 2px;
}

.cal-month-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border: none;
  background: transparent;
  color: var(--color-text);
  font: inherit;
  font-weight: 600;
  font-size: 15px;
  cursor: default;
  padding: 4px 6px;
  border-radius: var(--radius-sm);
}

.cal-chevron {
  display: inline-flex;
  font-size: 10px;
  color: var(--color-text-muted);
}

.cal-nav {
  display: flex;
  gap: 2px;
}

.cal-icon-btn {
  width: 28px;
  height: 28px;
  border: none;
  background: transparent;
  color: var(--color-text-muted);
  border-radius: 999px;
  cursor: pointer;
  font-size: 18px;
  line-height: 1;
}

.cal-icon-btn:hover {
  background: var(--color-bg);
  color: var(--color-text);
}

.cal-weekdays {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 2px;
  margin-bottom: 4px;
  text-align: center;
  font-size: 12px;
  font-weight: 600;
  color: var(--color-text-muted);
}

.cal-weekdays span {
  padding: 4px 0;
}

.cal-grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 2px;
}

.cal-day {
  width: 100%;
  aspect-ratio: 1;
  border: none;
  background: transparent;
  color: var(--color-text);
  border-radius: 999px;
  cursor: pointer;
  font: inherit;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}

.cal-day:hover:not(.is-selected) {
  background: var(--color-bg);
}

.cal-day.is-out {
  color: #a0a7b4;
}

.cal-day.is-today:not(.is-selected) {
  background: var(--color-bg);
  box-shadow: inset 0 0 0 1px var(--color-border);
}

.cal-day.is-selected {
  background: var(--color-accent);
  color: #ffffff;
  font-weight: 600;
}

.cal-day.is-selected:hover {
  background: var(--color-accent-hover);
}
</style>
