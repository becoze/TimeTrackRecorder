<script setup lang="ts">
import { computed, onMounted, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import TimelineView from "./TimelineView.vue";
import ReviewView from "./ReviewView.vue";
import PropertyEditor from "../components/Editor/PropertyEditor.vue";
import CanvasWorkspace from "../components/Timeline/CanvasWorkspace.vue";
import ActivityJourney from "../components/Review/ActivityJourney.vue";
import { provideHomeReview } from "../composables/useHomeReview";
import { useActivities } from "../composables/useActivities";
import { usePlans } from "../composables/usePlans";
import { useHomeLoadToast } from "../composables/useHomeLoadToast";
import { useTimelineViewport } from "../composables/useTimelineViewport";
import { utcIsoToLocalParts } from "../lib/timeline/aoInterval";
import { useRightClickExit } from "../composables/useRightClickExit";
import {
  isHomeTextEditTarget,
  peelCalOrCreate,
} from "../lib/desktop/homeBack";

const route = useRoute();
const router = useRouter();
const { selectedId, dismiss, select, activities, load } = useActivities();
// Home owns the activities and plans loads; the canvas, editor and Review read them.
void load();
void usePlans().load();
// A failed load is said, never shown as an empty timeline (V3.2 T50).
useHomeLoadToast();
const { armCanvasFollow } = useTimelineViewport();
const hasEditor = computed(() => selectedId.value != null);
provideHomeReview();

const { rightClickExit } = useRightClickExit();

/** T11: Cal peel → cancel create → dismiss selection. */
async function onHomeContextMenu(e: MouseEvent) {
  if (!rightClickExit.value) return;
  if (isHomeTextEditTarget(e.target)) return;
  e.preventDefault();
  e.stopPropagation();
  if (peelCalOrCreate()) return;
  if (selectedId.value != null) {
    await dismiss();
  }
}

async function openAoFromQuery() {
  const raw = route.query.ao;
  const id = typeof raw === "string" ? Number(raw) : NaN;
  if (!Number.isFinite(id)) return;
  await load();
  const ao = activities.value.find((a) => a.id === id);
  if (!ao) return;
  const parts = utcIsoToLocalParts(ao.start_at);
  armCanvasFollow(parts.date, parts.minutes);
  await select(id);
  await router.replace({ path: "/", query: {} });
}

onMounted(() => {
  void openAoFromQuery();
});

watch(
  () => route.query.ao,
  () => {
    void openAoFromQuery();
  },
);
</script>

<template>
  <CanvasWorkspace class="home" gutter-label="Resize timeline and review" @contextmenu="onHomeContextMenu">
      <template #list><ActivityJourney /></template>
      <template #main><TimelineView /></template>
      <template #info>
        <PropertyEditor v-if="hasEditor" key="detail" />
        <ReviewView v-else key="review" />
      </template>
  </CanvasWorkspace>
</template>
