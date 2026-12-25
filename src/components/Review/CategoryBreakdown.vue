<script setup lang="ts">
import { computed } from "vue";
import { useCategories } from "../../composables/useCategories";
import { useHomeReview } from "../../composables/useHomeReview";
import { formatDuration, sharePercent, type DaySummary } from "../../lib/review/daySummary";
import { activityTitle } from "../../lib/review/dayDial";
import Chevron from "../ui/Chevron.vue";
import Icon from "../ui/Icon.vue";

const props = defineProps<{ day: DaySummary; context?: Pick<ReturnType<typeof useHomeReview>, "filter" | "hovered" | "select"> }>();
const expanded = defineModel<boolean>("expanded", { required: true });
const { filter, hovered, select } = props.context ?? useHomeReview();
const { categories } = useCategories();

const groups = computed(() => {
  const peak = Math.max(1, ...props.day.categories.map((cat) => cat.durationMinutes));
  return props.day.categories.map((cat) => {
    const rows = props.day.segments.get(cat.id) ?? [];
    return {
      ...cat,
      key: cat.id ?? "uncategorized" as const,
      colour: rows[0]?.colour || "var(--color-text-muted)",
      bars: [
        { kind: "lines", rows: rows.filter((r) => r.kind !== "dot"), width: `${100 * cat.durationMinutes / peak}%` },
        { kind: "dots", rows: rows.filter((r) => r.kind === "dot"), width: "100%" },
      ],
    };
  });
});

// Leave every category the same scale. Dots sit beside the timed sections.
const hasDots = computed(() => props.day.activities.some((row) => row.kind === "dot"));

// Keep a way back when a calendar selection does not have a category row today.
const extraFilter = computed(() => {
  const key = filter.value;
  if (key == null || groups.value.some((cat) => cat.key === key)) return null;
  if (key === "uncategorized") return "Uncategorized";
  if (typeof key === "number") return categories.value.find((c) => c.id === key)?.name || "Category";
  return key.name || "Untitled";
});
const detailLabel = computed(() => expanded.value ? "Hide category details" : "Show category details");
</script>

<template>
  <section class="category-card" aria-label="By category" :class="{ detailed: expanded }">
    <header>
      <h2>By category</h2>
      <button
        class="expand"
        type="button"
        :aria-expanded="expanded"
        :aria-label="detailLabel"
        :title="detailLabel"
        @click="expanded = !expanded"
      >
        <Chevron :dir="expanded ? 'up' : 'down'" />
      </button>
    </header>
    <button
      v-if="extraFilter"
      class="clear"
      type="button"
      :title="'Clear filter · ' + extraFilter"
      @click="filter = null"
    >
      <Icon name="filter" /><span>{{ extraFilter }}</span><Icon name="close" />
    </button>
    <p v-if="!groups.length" class="empty">No activities this day.</p>
    <ul v-else class="breakdown">
      <li v-for="cat in groups" :key="cat.key">
        <button
          type="button"
          class="category"
          :aria-pressed="filter === cat.key"
          :title="(filter === cat.key ? 'Clear filter · ' : 'Highlight · ') + cat.name"
          @click="filter = filter === cat.key ? null : cat.key"
        >
          <i class="swatch" :style="{ backgroundColor: cat.colour }" />
          <span class="name">{{ cat.name }}</span>
          <Icon v-if="filter === cat.key" name="success" />
          <span class="amount">
            {{ formatDuration(cat.durationMinutes) }}
            <span class="share" :aria-hidden="!expanded">
              <span> · {{ sharePercent(cat.durationMinutes, day.totalMinutes) }}% · {{ cat.activityCount }}</span>
            </span>
          </span>
        </button>
        <div class="review-detail" :inert="!expanded">
          <div>
            <div class="segments" :class="{ 'with-dots': hasDots }">
              <div v-for="bar in cat.bars" :key="bar.kind" class="bar" :style="{ width: bar.width }">
                <button
                  v-for="row in bar.rows"
                  :key="row.id"
                  type="button"
                  class="segment"
                  :class="{ linked: hovered === row.id, dot: row.kind === 'dot' }"
                  :style="{ flexGrow: row.durationMinutes, color: row.colour || 'var(--color-text-muted)' }"
                  :aria-label="activityTitle(row)"
                  :title="activityTitle(row)"
                  @pointerenter="hovered = row.id"
                  @pointerleave="hovered = null"
                  @focus="hovered = row.id"
                  @blur="hovered = null"
                  @click="select(row.id)"
                />
              </div>
            </div>
          </div>
        </div>
      </li>
    </ul>
    <div class="review-detail" :inert="!expanded">
      <p class="total">
        <span>Total tracked</span>
        <span>{{ formatDuration(day.totalMinutes) }} · {{ day.activities.length }} {{ day.activities.length === 1 ? "activity" : "activities" }}</span>
      </p>
    </div>
  </section>
</template>

<style scoped src="../../styles/shared/review-detail.css"></style>
<style scoped>
.category-card {
  --reveal: var(--ed-fade-ms);
  padding: var(--u-2);
  border-radius: var(--radius-block);
  corner-shape: var(--corner-shape);
  background: var(--color-surface);
  font-variant-numeric: tabular-nums;
}

.category-card.detailed {
  --reveal: var(--ed-grow-ms);
}

button,
header,
.total {
  display: flex;
  align-items: center;
  gap: var(--u-1);
}

button {
  cursor: pointer;
  background: none;
  padding: 0;
  color: inherit;
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
}

button:hover {
  background: var(--color-bg);
}

header,
.total {
  justify-content: space-between;
}

h2 {
  font-size: var(--size-section);
  line-height: var(--lh-section);
  font-weight: 700;
  margin: 0;
}

.expand {
  justify-content: center;
  width: var(--u-4);
  height: var(--u-4);
  color: var(--color-text-muted);
}

.clear {
  max-width: 100%;
  margin-top: var(--u-1);
  min-height: var(--u-3);
  color: var(--color-mark);
}

.empty {
  margin: var(--u-3) auto;
  color: var(--color-text-muted);
  text-align: center;
}

.breakdown {
  margin: var(--u-2) 0 0;
  list-style: none;
  padding: 0;
}

.category {
  width: 100%;
  min-height: calc(var(--u-4) + var(--u-1));
  text-align: left;
  transition: min-height var(--reveal) var(--ed-ease), color var(--ed-fade-ms) ease;
}

.category[aria-pressed="true"] {
  color: var(--color-mark);
}

.swatch {
  display: block;
  flex: none;
  width: var(--u-1);
  height: var(--u-1);
  border-radius: 50%;
  transition: opacity var(--ed-fade-ms) ease, margin var(--reveal) var(--ed-ease);
}

.detailed .swatch {
  margin-inline-end: calc(-2 * var(--u-1));
  opacity: 0;
}

.name,
.clear span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.amount {
  display: flex;
  margin-left: auto;
  white-space: nowrap;
  transition: color var(--ed-fade-ms) ease;
}

.share {
  display: grid;
  grid-template-columns: 0fr;
  opacity: 0;
  transition: grid-template-columns var(--reveal) var(--ed-ease), opacity var(--ed-fade-ms) ease;
}

.share span {
  min-width: 0;
  overflow: hidden;
  white-space: pre;
}

.detailed .share {
  grid-template-columns: 1fr;
  opacity: 1;
}

.detailed .amount,
.total {
  color: var(--color-text-muted);
}

.detailed .name {
  font-weight: 700;
}

.detailed .category {
  min-height: var(--u-4);
}

.segments {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 0;
  min-height: var(--u-3);
}

.segments.with-dots {
  grid-template-columns: minmax(0, 1fr) var(--u-3);
}

.bar {
  display: flex;
  align-items: center;
  min-width: min(100%, var(--u-1));
  gap: 2px;
  overflow-x: auto;
  scrollbar-width: thin;
}

.segment {
  flex: 0 0 0;
  min-width: 3px;
  height: var(--u-3);
  justify-content: center;
  outline-offset: -2px;
}

.segment::before {
  content: "";
  background: currentColor;
  width: 100%;
  height: var(--u-1);
  transition: height var(--ed-fade-ms) var(--ed-ease), width var(--ed-fade-ms) var(--ed-ease);
}

.segment:first-child::before { border-start-start-radius: 999px; border-end-start-radius: 999px; }
.segment:last-child::before { border-start-end-radius: 999px; border-end-end-radius: 999px; }
.segment.linked::before { height: var(--u-2); }

.dot {
  flex-basis: var(--u-3);
}

.dot::before {
  width: var(--u-1);
  border-radius: 50%;
}

.dot.linked::before {
  width: var(--u-2);
}

.total {
  margin: 0;
  flex-wrap: wrap;
}

.total > span {
  padding-top: var(--u-2);
}

/* Keep the heading and four compact rows above a five-week calendar at 900 × 640. */
@media (max-height: 680px) {
  .category-card {
    padding-block: var(--u-1);
  }
  .expand {
    height: var(--u-3);
  }
  .breakdown {
    margin-top: var(--u-1);
  }
  .category {
    min-height: var(--u-4);
  }
}
</style>
