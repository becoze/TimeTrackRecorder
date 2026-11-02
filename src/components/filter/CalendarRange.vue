<script setup lang="ts">
import { computed, ref } from "vue";
import Chevron from "../ui/Chevron.vue";

const props = defineProps<{
  from: string | null;
  to: string | null;
}>();

const emit = defineEmits<{
  pick: [iso: string];
}>();

const view = ref(props.from || todayIso());

function todayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

const yearMonth = computed(() => {
  const [y, m] = view.value.split("-").map(Number);
  return { y, m };
});

const label = computed(() => {
  const { y, m } = yearMonth.value;
  return new Date(y, m - 1, 1).toLocaleString(undefined, {
    month: "long",
    year: "numeric",
  });
});

type DayCell = {
  iso: string | null;
  day: number | null;
  end: boolean;
  mid: boolean;
  tailL: boolean;
  tailR: boolean;
  capL: boolean;
  capR: boolean;
};

function shiftIso(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(y, m - 1, d + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

function blank(): DayCell {
  return {
    iso: null,
    day: null,
    end: false,
    mid: false,
    tailL: false,
    tailR: false,
    capL: false,
    capR: false,
  };
}

const weeks = computed(() => {
  const { y, m } = yearMonth.value;
  const first = new Date(y, m - 1, 1);
  let mondayOffset = first.getDay() - 1;
  if (mondayOffset < 0) mondayOffset = 6;
  const daysInMonth = new Date(y, m, 0).getDate();
  const cells: DayCell[] = [];
  for (let i = 0; i < mondayOffset; i++) cells.push(blank());
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    cells.push({ ...blank(), iso, day: d });
  }
  while (cells.length % 7 !== 0) cells.push(blank());

  let lo: string | null = null;
  let hi: string | null = null;
  if (props.from) {
    const b = props.to ?? props.from;
    lo = props.from <= b ? props.from : b;
    hi = props.from <= b ? b : props.from;
  }
  const single = lo != null && lo === hi;

  const rows: DayCell[][] = [];
  for (let i = 0; i < cells.length; i += 7) {
    const row = cells.slice(i, i + 7);
    if (lo && hi) {
      row.forEach((c, col) => {
        if (!c.iso) return;
        const prev = shiftIso(c.iso, -1);
        const next = shiftIso(c.iso, 1);
        const prevIn = prev >= lo && prev <= hi;
        const nextIn = next >= lo && next <= hi;
        if (single) {
          c.end = c.iso === lo;
          return;
        }
        const inRange = c.iso >= lo && c.iso <= hi;
        c.end = c.iso === lo || c.iso === hi;
        c.mid = inRange && !c.end;
        if (c.iso === lo && nextIn) c.tailR = true;
        if (c.iso === hi && prevIn) c.tailL = true;
        if ((c.tailL || c.mid) && col === 0 && prevIn) c.capL = true;
        if ((c.tailR || c.mid) && col === 6 && nextIn) c.capR = true;
      });
    }
    rows.push(row);
  }
  return rows;
});

function prevMonth() {
  const { y, m } = yearMonth.value;
  const d = new Date(y, m - 2, 1);
  view.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

</script>

<template>
  <div class="cal">
    <div class="cal-head">
      <button type="button" class="nav" title="Previous month" aria-label="Previous month" @click="prevMonth">
        <Chevron dir="left" />
      </button>
      <span>{{ label }}</span>
      <button
        type="button"
        class="nav"
        title="Next month"
        aria-label="Next month"
        @click="
          () => {
            const { y, m } = yearMonth;
            const d = new Date(y, m, 1);
            view = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
          }
        "
      >
        <Chevron dir="right" />
      </button>
    </div>
    <div class="dow">
      <span v-for="w in ['M', 'T', 'W', 'T', 'F', 'S', 'S']" :key="w">{{ w }}</span>
    </div>
    <div class="weeks">
      <div v-for="(row, ri) in weeks" :key="ri" class="week">
        <button
          v-for="(c, i) in row"
          :key="i"
          type="button"
          class="cell"
          :class="{
            empty: !c.iso,
            mid: c.mid,
            end: c.end,
            'tail-l': c.tailL,
            'tail-r': c.tailR,
            'cap-l': c.capL,
            'cap-r': c.capR,
          }"
          :disabled="!c.iso"
          @click="c.iso && emit('pick', c.iso)"
        >
          <span v-if="c.tailL || c.tailR" class="tail" />
          <span v-if="c.end" class="dot" />
          <span class="n">{{ c.day ?? "" }}</span>
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.cal {
  width: 16rem;
  padding: var(--u-1);
}
.cal-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: var(--size-body);
  font-weight: 700;
  margin-bottom: var(--u-1);
}
.nav {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: none;
  background: transparent;
  cursor: pointer;
  font: inherit;
  padding: 0 var(--u-1);
}
.dow {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  text-align: center;
  font-size: var(--size-label);
  color: var(--color-text-muted);
  margin-bottom: var(--u-1);
}
.weeks {
  display: flex;
  flex-direction: column;
  gap: var(--u-1);
}
.week {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
}
.cell {
  position: relative;
  border: none;
  background: transparent;
  height: var(--control-h);
  padding: 0;
  font: inherit;
  font-size: var(--size-body);
  color: var(--color-text);
  cursor: pointer;
  font-variant-numeric: tabular-nums;
}
.cell.empty {
  cursor: default;
}
.cell.mid {
  background: var(--color-bg);
}
.n {
  position: relative;
  z-index: 2;
}
.dot {
  position: absolute;
  z-index: 1;
  left: 50%;
  top: 50%;
  width: var(--control-h);
  height: var(--control-h);
  border-radius: 999px;
  background: var(--color-accent);
  transform: translate(-50%, -50%);
}
.cell.end .n {
  color: var(--color-on-accent);
}
.tail {
  position: absolute;
  z-index: 0;
  top: 0;
  height: 100%;
  width: 50%;
  background: var(--color-bg);
}
.tail-r .tail {
  right: 0;
}
.tail-l .tail {
  left: 0;
}
.cell.mid.cap-r,
.tail-r.cap-r .tail {
  border-top-right-radius: var(--radius-control);
  border-bottom-right-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
}
.cell.mid.cap-l,
.tail-l.cap-l .tail {
  border-top-left-radius: var(--radius-control);
  border-bottom-left-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
}
</style>
