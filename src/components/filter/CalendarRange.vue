<script setup lang="ts">
import { computed, ref } from "vue";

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

const cells = computed(() => {
  const { y, m } = yearMonth.value;
  const first = new Date(y, m - 1, 1);
  let mondayOffset = first.getDay() - 1;
  if (mondayOffset < 0) mondayOffset = 6;
  const daysInMonth = new Date(y, m, 0).getDate();
  const out: { iso: string | null; day: number | null }[] = [];
  for (let i = 0; i < mondayOffset; i++) out.push({ iso: null, day: null });
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    out.push({ iso, day: d });
  }
  return out;
});

function prevMonth() {
  const { y, m } = yearMonth.value;
  const d = new Date(y, m - 2, 1);
  view.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

function inRange(iso: string): boolean {
  if (!props.from) return false;
  const a = props.from;
  const b = props.to ?? props.from;
  const lo = a <= b ? a : b;
  const hi = a <= b ? b : a;
  return iso >= lo && iso <= hi;
}

function isEnd(iso: string): boolean {
  if (!props.from) return false;
  const b = props.to ?? props.from;
  return iso === props.from || iso === b;
}
</script>

<template>
  <div class="cal">
    <div class="cal-head">
      <button type="button" class="nav" @click="prevMonth">‹</button>
      <span>{{ label }}</span>
      <button
        type="button"
        class="nav"
        @click="
          () => {
            const { y, m } = yearMonth;
            const d = new Date(y, m, 1);
            view = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
          }
        "
      >
        ›
      </button>
    </div>
    <div class="dow">
      <span v-for="w in ['M', 'T', 'W', 'T', 'F', 'S', 'S']" :key="w">{{ w }}</span>
    </div>
    <div class="grid">
      <button
        v-for="(c, i) in cells"
        :key="i"
        type="button"
        class="cell"
        :class="{
          empty: !c.iso,
          in: c.iso && inRange(c.iso),
          end: c.iso && isEnd(c.iso),
        }"
        :disabled="!c.iso"
        @click="c.iso && emit('pick', c.iso)"
      >
        {{ c.day ?? "" }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.cal {
  width: 16rem;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: var(--space-2);
}
.cal-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 13px;
  font-weight: 600;
  margin-bottom: 6px;
}
.nav {
  border: none;
  background: transparent;
  cursor: pointer;
  font: inherit;
  padding: 0 6px;
}
.dow,
.grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 2px;
  text-align: center;
}
.dow {
  font-size: 10px;
  color: var(--color-text-muted);
  margin-bottom: 4px;
}
.cell {
  border: none;
  background: transparent;
  height: 28px;
  border-radius: 999px;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.cell.empty {
  cursor: default;
}
.cell.in {
  background: #e8e8e8;
  border-radius: 0;
}
.cell.end {
  background: #2a2a2a;
  color: #fff;
  border-radius: 999px;
}
</style>
