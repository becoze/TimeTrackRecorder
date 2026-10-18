<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { onBeforeRouteLeave, useRoute, useRouter } from "vue-router";
import GroupCanvas from "../components/Timeline/GroupCanvas.vue";
import GroupDayRail from "../components/Timeline/GroupDayRail.vue";
import GroupMemberPane from "../components/Editor/GroupMemberPane.vue";
import GroupSummary from "../components/Editor/GroupSummary.vue";
import GroupImportOverlay from "../components/Editor/GroupImportOverlay.vue";
import PomodoroBuilderOverlay from "../components/Editor/PomodoroBuilderOverlay.vue";
import { useGroupCreateMethod } from "../composables/useGroupCreateMethod";
import { useGroupSandboxCamera } from "../composables/useGroupSandboxCamera";
import { useTemplates } from "../composables/useTemplates";
import { useGroupTemplates } from "../composables/useGroupTemplates";
import type { CreateMethod } from "../composables/useCreateMethod";
import { useRightClickExit } from "../composables/useRightClickExit";
import { useReduceMotion } from "../composables/useReduceMotion";
import {
  isHomeTextEditTarget,
  peelCalOrCreate,
  registerCalBack,
} from "../lib/desktop/homeBack";
import {
  infoPaneTransition,
  infoPaneTransitionCssVars,
} from "../lib/motion/infoPaneTransition";
import {
  getGroupById,
  listLiveMembers,
  countLiveMembers,
  insertMember,
} from "../lib/db/groups";
import {
  buildPomodoroRows,
  type PomodoroDraft,
} from "../lib/timeline/planMath";
import {
  GROUP_IMPORT_DURATION_MIN,
  importStampOffset,
} from "../lib/timeline/groupImport";
import type { GroupTemplate, GroupTemplateMember } from "../lib/models/types";

const MIN_PANE_PX = 300;
const GUTTER_PX = 5;

const route = useRoute();
const router = useRouter();
const { createMethod, setCreateMethod } =
  useGroupCreateMethod();
const { rightClickExit } = useRightClickExit();
const { dayPickActive, exitDayPick, jumpToAbs, animateJumpToAbs } =
  useGroupSandboxCamera();
const { templates, load: loadTemplates } = useTemplates();
const { rename: renameGroup, remove: removeGroup } = useGroupTemplates();
const canvasRef = ref<{ abortIncompleteCreate: () => boolean } | null>(null);
const importOpen = ref(false);
const builderOpen = ref(route.query.pomodoro === "1");
const builderFail = ref<string | null>(null);
const importEnabled = computed(() => templates.value.length > 0);
const { effectiveReduce } = useReduceMotion();
const infoTransitionName = computed(() =>
  effectiveReduce.value ? undefined : "info-pane",
);
const infoCssVars = infoPaneTransitionCssVars();

const group = ref<GroupTemplate | null>(null);
const members = ref<GroupTemplateMember[]>([]);
const selectedId = ref<number | null>(null);
const nameDraft = ref("");
const loadError = ref<string | null>(null);
const stampError = ref<string | null>(null);

const homeRef = ref<HTMLElement | null>(null);
const leftWidthPx = ref<number | null>(null);
const dragging = ref(false);
let nameTimer: ReturnType<typeof setTimeout> | null = null;
let pruned = false;

const selectedMember = computed(
  () => members.value.find((m) => m.id === selectedId.value) ?? null,
);

function peelDayPick(): boolean {
  if (!dayPickActive.value) return false;
  exitDayPick();
  return true;
}

function groupIdFromRoute(): number | null {
  const raw = route.params.id;
  const id = typeof raw === "string" ? Number(raw) : Number(raw);
  return Number.isFinite(id) && id > 0 ? id : null;
}

async function reloadMembers() {
  if (!group.value) return;
  members.value = await listLiveMembers(group.value.id);
  if (
    selectedId.value != null &&
    !members.value.some((m) => m.id === selectedId.value)
  ) {
    selectedId.value = null;
  }
}

async function loadGroup() {
  const id = groupIdFromRoute();
  if (id == null) {
    await router.replace({ name: "library-groups" });
    return;
  }
  const row = await getGroupById(id);
  if (!row || row.deleted_at) {
    await router.replace({ name: "library-groups" });
    return;
  }
  group.value = row;
  nameDraft.value = row.name;
  await reloadMembers();
  if (route.query.pomodoro === "1") builderOpen.value = true;
}

async function flushName() {
  if (nameTimer) {
    clearTimeout(nameTimer);
    nameTimer = null;
  }
  if (!group.value || pruned) return;
  const next = nameDraft.value.trim() || "untitled";
  if (next === group.value.name) return;
  group.value = await renameGroup(group.value.id, next);
  nameDraft.value = group.value.name;
}

function onNameInput() {
  if (nameTimer) clearTimeout(nameTimer);
  nameTimer = setTimeout(() => {
    void flushName();
  }, 200);
}

async function pruneIfEmpty(): Promise<boolean> {
  if (!group.value || pruned) return false;
  const n = await countLiveMembers(group.value.id);
  if (n > 0) return false;
  pruned = true;
  await removeGroup(group.value.id);
  return true;
}

async function goBack() {
  await flushName();
  await pruneIfEmpty();
  await router.push({ name: "library-groups" });
}

onBeforeRouteLeave(async (to, from) => {
  if (
    to.name === from.name &&
    String(to.params.id) === String(from.params.id)
  ) {
    return;
  }
  await flushName();
  await pruneIfEmpty();
});

function clampLeft(px: number, containerW: number): number {
  const max = containerW - MIN_PANE_PX - GUTTER_PX;
  return Math.max(MIN_PANE_PX, Math.min(max, px));
}

function onGutterPointerDown(e: PointerEvent) {
  const home = homeRef.value;
  if (!home) return;
  e.preventDefault();
  dragging.value = true;
  const rect = home.getBoundingClientRect();
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  const onMove = (ev: PointerEvent) => {
    leftWidthPx.value = clampLeft(ev.clientX - rect.left, rect.width);
  };
  const onUp = () => {
    dragging.value = false;
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onUp);
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
  onMove(e);
}

function onWindowResize() {
  const home = homeRef.value;
  const left = leftWidthPx.value;
  if (!home || left == null) return;
  leftWidthPx.value = clampLeft(left, home.getBoundingClientRect().width);
}

function onContextMenu(e: MouseEvent) {
  if (!rightClickExit.value) return;
  if (isHomeTextEditTarget(e.target)) return;
  e.preventDefault();
  e.stopPropagation();
  if (peelCalOrCreate()) return;
  selectedId.value = null;
}

function onPick(method: CreateMethod) {
  // A failed save reverts the toggle, which is what the user sees.
  setCreateMethod(method).catch((e) => console.error("Create method save failed", e));
}

function closeBuilder() {
  builderOpen.value = false;
  if (route.query.pomodoro !== "1") return;
  void router.replace({
    name: "library-group-sandbox",
    params: { id: String(route.params.id) },
    query: {},
  });
}

function onSummarySelect(id: number) {
  selectedId.value = id;
  const member = members.value.find((m) => m.id === id);
  if (member) animateJumpToAbs(member.offset_min);
}

function toggleImport() {
  if (!importEnabled.value) return;
  importOpen.value = !importOpen.value;
}

async function onPomodoroCreate(draft: PomodoroDraft) {
  if (!group.value) return;
  builderFail.value = null;
  const rows = buildPomodoroRows(draft, appendAt.value);
  try {
    let firstId: number | null = null;
    let firstOffset = 0;
    for (const row of rows) {
      const created = await insertMember(group.value.id, {
        topic: row.topic,
        colour: row.colour,
        note: null,
        category_ids: [],
        offset_min: row.offset_min,
        duration_min: row.duration_min,
      });
      if (firstId == null) {
        firstId = created.id;
        firstOffset = created.offset_min;
      }
    }
    closeBuilder();
    await reloadMembers();
    if (firstId != null) {
      selectedId.value = firstId;
      jumpToAbs(firstOffset);
    }
  } catch (e) {
    builderFail.value = e instanceof Error ? e.message : String(e);
    console.error("Pomodoro create failed", e);
  }
}

const appendAt = computed(() => {
  let end = 0;
  for (const m of members.value) {
    end = Math.max(end, m.offset_min + m.duration_min);
  }
  return end;
});

async function onImportPick(templateId: number) {
  importOpen.value = false;
  if (!group.value) return;
  const tpl = templates.value.find((t) => t.id === templateId);
  if (!tpl) return;
  canvasRef.value?.abortIncompleteCreate();
  stampError.value = null;
  try {
    const offset = importStampOffset(members.value);
    const row = await insertMember(group.value.id, {
      topic: tpl.topic,
      colour: tpl.colour,
      note: tpl.note,
      category_ids: tpl.category_ids,
      offset_min: offset,
      duration_min: GROUP_IMPORT_DURATION_MIN,
    });
    await reloadMembers();
    selectedId.value = row.id;
    jumpToAbs(row.offset_min);
  } catch (e) {
    stampError.value = e instanceof Error ? e.message : String(e);
    console.error("Import stamp failed", e);
  }
}

async function onMemberDeleted() {
  await reloadMembers();
  selectedId.value = null;
  if (members.value.length === 0) {
    const gone = await pruneIfEmpty();
    if (gone) await router.push({ name: "library-groups" });
  }
}

const timelinePaneStyle = computed(() => {
  if (leftWidthPx.value == null) {
    return { flex: "1 1 50%", minWidth: `${MIN_PANE_PX}px` };
  }
  return {
    flex: `0 0 ${leftWidthPx.value}px`,
    width: `${leftWidthPx.value}px`,
    minWidth: `${MIN_PANE_PX}px`,
  };
});

onMounted(() => {
  window.addEventListener("resize", onWindowResize);
  registerCalBack(peelDayPick);
  void loadTemplates();
  void loadGroup().catch((e) => {
    loadError.value = e instanceof Error ? e.message : String(e);
  });
});

watch(
  () => route.params.id,
  () => {
    pruned = false;
    void loadGroup();
  },
);

onUnmounted(() => {
  window.removeEventListener("resize", onWindowResize);
  registerCalBack(null);
  if (nameTimer) clearTimeout(nameTimer);
});
</script>

<template>
  <section
    v-if="group"
    ref="homeRef"
    class="sandbox"
    :class="{ 'sandbox--dragging': dragging }"
    :style="infoCssVars"
    @contextmenu="onContextMenu"
  >
    <header class="sandbox-head">
      <button type="button" class="back" @click="goBack">← Groups</button>
      <input
        v-model="nameDraft"
        class="name"
        type="text"
        aria-label="Group name"
        @input="onNameInput"
        @blur="flushName"
      />
      <div class="segment" role="radiogroup" aria-label="Create method">
        <button
          type="button"
          class="segment-btn"
          role="radio"
          :aria-checked="createMethod === 'draw'"
          :class="{ active: createMethod === 'draw' }"
          @click="onPick('draw')"
        >
          Draw
        </button>
        <button
          type="button"
          class="segment-btn"
          role="radio"
          :aria-checked="createMethod === 'precision'"
          :class="{ active: createMethod === 'precision' }"
          @click="onPick('precision')"
        >
          Precision
        </button>
      </div>
      <div class="import-wrap" data-pomodoro-builder>
        <button
          type="button"
          class="import-btn"
          data-pomodoro-builder
          :aria-expanded="builderOpen"
          @click="builderOpen = !builderOpen"
        >
          Pomodoro Builder
        </button>
        <PomodoroBuilderOverlay
          v-if="builderOpen"
          :append-at="appendAt"
          :fail="builderFail"
          @close="closeBuilder"
          @create="onPomodoroCreate"
        />
      </div>
      <div class="import-wrap">
        <button
          type="button"
          class="import-btn"
          :disabled="!importEnabled"
          :aria-expanded="importOpen"
          aria-haspopup="listbox"
          data-group-import
          @click="toggleImport"
        >
          Import
        </button>
        <GroupImportOverlay
          v-if="importOpen"
          :templates="templates"
          @pick="onImportPick"
          @close="importOpen = false"
        />
      </div>
      <p v-if="stampError" class="stamp-err">{{ stampError }}</p>
    </header>

    <div class="split">
      <div class="pane pane-timeline" :style="timelinePaneStyle">
        <div class="timeline-pane">
          <div class="timeline-canvas-wrap">
            <GroupCanvas
              ref="canvasRef"
              :group-id="group.id"
              :members="members"
              :selected-id="selectedId"
              :reload="reloadMembers"
              @select="selectedId = $event"
              @empty="selectedId = null"
            />
          </div>
          <GroupDayRail />
        </div>
      </div>
      <div
        class="gutter"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize canvas and member pane"
        tabindex="0"
        @pointerdown="onGutterPointerDown"
      />
      <div class="pane pane-info">
        <Transition
          :name="infoTransitionName"
          :mode="infoPaneTransition.vueMode"
        >
          <GroupMemberPane
            v-if="selectedMember"
            :key="selectedMember.id"
            :member="selectedMember"
            class="info-fill"
            @refresh="reloadMembers"
            @deleted="onMemberDeleted"
            @close="selectedId = null"
          />
          <GroupSummary
            v-else
            key="summary"
            class="info-fill"
            :members="members"
            @select="onSummarySelect"
          />
        </Transition>
      </div>
    </div>
  </section>
  <p v-else-if="loadError" class="err">{{ loadError }}</p>
</template>

<style scoped>
.sandbox {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}
.sandbox--dragging {
  cursor: col-resize;
  user-select: none;
}
.sandbox-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  flex: 0 0 auto;
  padding: 8px 12px;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface);
}
.back {
  flex: 0 0 auto;
  border: 1px solid var(--color-border);
  background: var(--color-bg);
  color: var(--color-text);
  border-radius: 6px;
  padding: 6px 10px;
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.name {
  flex: 1 1 auto;
  min-width: 0;
  border: 1px solid var(--color-border);
  background: var(--color-bg);
  color: var(--color-text);
  border-radius: 6px;
  padding: 6px 10px;
  font: inherit;
  font-size: 14px;
  font-weight: 600;
}
.segment {
  flex: 0 0 auto;
  display: grid;
  grid-template-columns: 1fr 1fr;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  overflow: hidden;
  background: var(--color-bg);
}
.segment-btn {
  border: none;
  background: transparent;
  padding: 6px 12px;
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  color: var(--color-text-muted);
}
.segment-btn + .segment-btn {
  border-left: 1px solid var(--color-border);
}
.segment-btn.active {
  background: var(--color-accent);
  color: #fff;
}
.import-wrap {
  position: relative;
  flex: 0 0 auto;
}
.import-btn {
  border: 1px solid var(--color-border);
  background: var(--color-bg);
  color: var(--color-text);
  border-radius: 6px;
  padding: 6px 12px;
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.import-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.stamp-err {
  flex: 1 1 100%;
  margin: 0;
  font-size: 12px;
  color: #c53030;
}
.split {
  display: flex;
  flex-direction: row;
  flex: 1 1 auto;
  min-height: 0;
  overflow: hidden;
}
.pane {
  min-width: 0;
  min-height: 0;
  height: 100%;
  overflow: hidden;
}
.pane-timeline {
  display: flex;
  flex-direction: column;
}
.timeline-pane {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: row;
}
.timeline-canvas-wrap {
  flex: 1;
  min-width: 0;
  min-height: 0;
}
.pane-info {
  flex: 1 1 50%;
  min-width: 300px;
  position: relative;
  background: var(--color-bg);
  border-left: 1px solid var(--color-border);
}
.info-fill {
  width: 100%;
  height: 100%;
  min-height: 0;
}
.info-pane-enter-active {
  transition:
    opacity var(--info-enter-ms) var(--info-ease),
    transform var(--info-enter-ms) var(--info-ease);
}
.info-pane-leave-active {
  transition:
    opacity var(--info-leave-ms) var(--info-ease),
    transform var(--info-leave-ms) var(--info-ease);
}
.info-pane-enter-from {
  opacity: 0;
  transform: translateX(var(--info-travel));
}
.info-pane-leave-to {
  opacity: 0;
  transform: translateX(var(--info-travel));
}
:global(html.reduce-motion) .info-pane-enter-active,
:global(html.reduce-motion) .info-pane-leave-active {
  transition: none !important;
}
:global(html.reduce-motion) .info-pane-enter-from,
:global(html.reduce-motion) .info-pane-leave-to {
  opacity: 1 !important;
  transform: none !important;
}
.gutter {
  flex: 0 0 5px;
  cursor: col-resize;
  background: var(--color-border);
}
.err {
  padding: var(--space-4);
  color: #c53030;
}
</style>
