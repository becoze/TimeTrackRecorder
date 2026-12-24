<script setup lang="ts">
import { CLOCK_SKINS, type ClockSkin } from "../../lib/review/clockSkin";
import type { DaySummary } from "../../lib/review/daySummary";
import Icon from "../ui/Icon.vue";
import ClockMenu from "./ClockMenu.vue";
import DayDial from "./DayDial.vue";

defineProps<{ card: HTMLElement; day: DaySummary; selected: ClockSkin }>();
defineEmits<{ pick: [skin: ClockSkin]; close: [by: "pointer" | "key"] }>();
</script>

<template>
  <ClockMenu data-clock-skins guard="[data-clock-skins]" :card="card" label="Clock skins" :columns="2"
    @close="$emit('close', $event)">
    <div class="skin-grid">
      <button v-for="name in CLOCK_SKINS" :key="name" type="button" :aria-pressed="name === selected"
        @click="$emit('pick', name)">
        <DayDial :day="day" :skin="name" preview />
        <span>{{ name }}<Icon v-if="name === selected" name="success" /></span>
      </button>
    </div>
  </ClockMenu>
</template>

<style scoped>
.skin-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--gap);
}
button {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--gap);
  padding: var(--u-1);
  background: transparent;
  color: var(--color-text);
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  cursor: pointer;
}
button[aria-pressed=true] {
  background: var(--color-bg);
}
button:hover {
  background: var(--color-border);
}
.day-dial {
  width: min(100%, clamp(64px, round(down, (100dvh - 288px) / 3, var(--unit)), 112px));
}
span {
  display: flex;
  justify-content: space-between;
  width: 100%;
  font-size: var(--size-body);
  line-height: var(--lh-body);
  font-weight: 700;
}
.icon {
  color: var(--color-mark);
}
</style>
