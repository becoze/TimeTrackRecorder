<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { elapsedMinutes } from "../../lib/time/elapsed";
import { formatMinutesToTime as clock, MINUTES_PER_DAY } from "../../lib/timeline/timeMath";
import { formatDuration } from "../../lib/review/daySummary";
import type { TrackingEntry } from "../../lib/review/trackingCalendar";
import { activityPage, trackingTimeline } from "../../lib/review/trackingTimeline";
import AoMark from "../ui/AoMark.vue";
import Chevron from "../ui/Chevron.vue";

const props = defineProps<{ entries: TrackingEntry[]; counting: boolean }>();
const overview = ref<HTMLElement | null>(null);
const width = ref(0);
const requested = ref(0);

watch(overview, (el, _, cleanup) => {
  if (!el) return;
  const resize = new ResizeObserver(([size]) => { width.value = size.contentRect.width; });
  resize.observe(el);
  cleanup(() => resize.disconnect());
});
const view = computed(() => trackingTimeline(props.entries, props.counting, width.value));
const page = computed(() => activityPage(view.value.details, requested.value));

function groupRange(entries: TrackingEntry[]) {
  const first = entries[0].startMinutes;
  const last = entries.reduce((latest, entry) => Math.max(latest, props.counting ? entry.startMinutes : entry.endMinutes), first);
  return first === last ? clock(first) : clock(first) + " – " + clock(last);
}

function range(item: TrackingEntry) {
  const start = clock(item.startMinutes);
  if (item.kind === "dot") return start;
  return start + " – " + (item.kind === "doing" ? "now" : clock(item.endMinutes));
}

function duration(item: TrackingEntry) {
  return item.kind === "dot" ? "Dot" : formatDuration(item.endMinutes - item.startMinutes);
}

function caption(entries: TrackingEntry[]) {
  if (entries.length > 1) return props.counting ? groupRange(entries) : formatDuration(elapsedMinutes(entries));
  return props.entries.length === 1 ? range(entries[0]) : duration(entries[0]);
}

function description(entries: TrackingEntry[]) {
  if (entries.length > 1) {
    return entries.length + " activities · " + groupRange(entries);
  }
  const item = entries[0];
  const parts = [item.topic, range(item), duration(item)];
  if (item.role === "end-stub" || item.role === "mid-stub") parts.push("From yesterday");
  if (item.role === "start-stub" || item.role === "mid-stub") parts.push("Into tomorrow");
  if (item.kind === "doing") parts.push("Doing");
  return parts.join(" · ");
}

function position(minute: number) {
  return minute / MINUTES_PER_DAY * 100 + "%";
}
</script>

<template>
  <section ref="overview" class="timeline" aria-label="Matching activities">
    <div v-if="view.labels.length > 1 || !view.details.length" class="captions">
      <button v-for="group in view.labels" :key="group.entries[0].id" type="button" class="caption"
        :aria-label="description(group.entries)"
        :style="{ left: group.left + 'px', width: group.width + 'px', '--centre': group.left + group.width / 2 + 'px',
          '--shift': group.anchor - group.left - group.width / 2 + 'px' }">
        <strong>{{ group.entries.length > 1 ? group.entries.length + " activities" : group.entries[0].topic }}</strong>
        <span>{{ caption(group.entries) }}</span>
        <span class="explain surface-float" role="tooltip">{{ description(group.entries) }}</span>
      </button>
    </div>
    <div v-else-if="counting" class="interval">{{ groupRange(view.details) }}</div>
    <div class="bands" aria-hidden="true">
      <div v-for="lane in view.lanes" :key="lane" class="band" />
      <span v-for="(bar, index) in view.bars" :key="index" class="bar"
        :class="{ point: bar.start === bar.end, dot: bar.entry?.kind === 'dot', combined: !bar.entry, stack: bar.count }"
        :style="{ '--start': position(bar.start), '--length': position(bar.end - bar.start), '--lane': bar.lane,
          '--colour': bar.entry?.colour || 'var(--color-text-muted)' }">
        <b v-if="bar.count">{{ bar.count }}</b>
        <AoMark v-if="bar.entry?.kind === 'doing'" head kind="doing" :colour="bar.entry.colour" />
      </span>
    </div>
    <div class="ticks" aria-hidden="true"><span v-for="tick in ['00', '06', '12', '18', '24']" :key="tick">{{ tick }}</span></div>
    <div v-if="page.rows.length" class="details">
      <div v-if="page.pages > 1" class="pagination">
        <span>{{ groupRange(page.rows) }}</span>
        <button type="button" class="btn icon" title="Earlier activities" aria-label="Earlier activities"
          :disabled="page.index === 0" @click="requested = page.index - 1"><Chevron dir="left" /></button>
        <span aria-live="polite">{{ page.index + 1 }} / {{ page.pages }}</span>
        <button type="button" class="btn icon" title="Later activities" aria-label="Later activities"
          :disabled="page.index + 1 === page.pages" @click="requested = page.index + 1"><Chevron dir="right" /></button>
      </div>
      <div class="entries">
        <button v-for="entry in page.rows" :key="entry.id" class="entry" type="button" :aria-label="description([entry])">
          <i :class="{ dot: entry.kind === 'dot' }" :style="{ '--colour': entry.colour || 'var(--color-text-muted)' }" />
          <strong>{{ entry.topic }}</strong>
          <span>{{ clock(entry.startMinutes) }} · {{ duration(entry) }}</span>
          <span class="explain surface-float" role="tooltip">{{ description([entry]) }}</span>
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped src="../../styles/shared/actions.css"></style>
<style scoped>
.timeline {
  margin-top: var(--u-2);
  font-size: var(--size-body);
  line-height: var(--lh-body);
  color: var(--color-text-muted);
}
.interval { text-align: center; margin-bottom: var(--u-2); }
.captions {
  position: relative;
  height: calc(7 * var(--unit));
}
.caption, .entry {
  padding: 0;
  border: 0;
  font: inherit;
  background: transparent;
  color: inherit;
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  cursor: help;
  display: grid;
  align-content: center;
  height: var(--action-h);
  gap: 2px;
}
.caption { position: absolute; grid-template-columns: minmax(0, 1fr); }
.caption > span:not(.explain) { font-size: var(--size-body); line-height: var(--lh-label); }
.caption::after {
  content: "";
  position: absolute;
  top: 100%;
  left: 50%;
  width: 1px;
  height: hypot(var(--shift), var(--u-2));
  transform-origin: top;
  transform: rotate(atan2(calc(-1 * var(--shift)), var(--u-2)));
  background: var(--color-text-muted);
  opacity: .6;
}
.timeline strong {
  color: var(--color-text);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.bands { position: relative; }
.band { height: var(--u-2); background: var(--color-bg); border-radius: var(--radius-control); corner-shape: var(--corner-shape); }
.band + .band { margin-top: 2px; }
.bar {
  display: grid;
  place-items: center;
  position: absolute;
  top: calc((var(--u-2) + 2px) * var(--lane));
  height: var(--u-2);
  left: var(--start);
  width: max(1px, var(--length));
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  background: var(--colour);
}
.combined { background: var(--color-text); }
.point, .entry i {
  --point: calc(var(--unit) * 1.5);
  width: var(--point);
  height: var(--point);
  border-radius: 50%;
  background: var(--colour);
}
.point {
  left: clamp(0px, var(--start) - var(--point) / 2, 100% - var(--point));
  margin-top: calc((var(--u-2) - var(--point)) / 2);
  z-index: 1;
  corner-shape: round;
}
.dot { background: var(--color-surface); border: 3px solid var(--colour); }
.stack {
  --point: var(--u-3);
  background: var(--color-border);
  color: var(--color-text);
}
.bar .ao-mark {
  position: absolute;
  left: 100%;
  translate: -50%;
  stroke: var(--color-surface);
  stroke-width: 1;
  paint-order: stroke;
}
.ticks, .pagination {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: var(--u-1);
  font-size: var(--size-label);
  line-height: var(--lh-label);
}
.details { border-top: 1px solid var(--color-border); margin-top: var(--u-1); padding-top: var(--u-1); }
.pagination { --action-h: var(--u-4); margin: 0; gap: var(--u-1); }
.pagination span:first-child { margin-right: auto; font-size: var(--size-body); }
.entries { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--u-1); }
.entry {
  position: relative;
  text-align: left;
  grid-template-columns: var(--u-2) minmax(0, 1fr);
  column-gap: calc(var(--unit) / 2);
}
.entry i { --point: var(--unit); grid-row: span 2; place-self: center; }
.entry i.dot { border-width: 2px; }
.entry > span:not(.explain) { font-size: var(--size-label); white-space: nowrap; }
.explain {
  display: none;
  position: absolute;
  bottom: calc(100% + 2px);
  left: 50%;
  translate: -50%;
  z-index: 3;
  width: max-content;
  max-width: 100cqi;
  padding: var(--u-1);
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  pointer-events: none;
  text-align: left;
  color: var(--color-text);
}
/* Keep even a very long name inside the chart when its label is near either edge. */
.caption .explain { translate: clamp(0px - var(--centre), -50%, 100cqi - var(--centre) - 100%); }
.entry:nth-child(odd) .explain { left: 0; translate: none; }
.entry:nth-child(even) .explain { left: auto; right: 0; translate: none; }
:is(.caption, .entry):is(:hover, :focus) { background: var(--color-bg); }
:is(.caption, .entry):hover .explain,
.timeline:not(:has(button:hover)) :is(.caption, .entry):focus .explain { display: block; }
@container (max-width: 240px) {
  .entry { grid-template-columns: var(--unit) minmax(0, 1fr); }
  .caption, .caption > span:not(.explain) { font-size: var(--size-label); }
}
</style>
