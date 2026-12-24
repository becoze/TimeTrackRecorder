<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { onBeforeRouteLeave, useRoute, useRouter } from "vue-router";
import GroupCanvas from "../components/Timeline/GroupCanvas.vue";
import DayRail from "../components/Timeline/DayRail.vue";
import CanvasRailRow from "../components/Timeline/CanvasRailRow.vue";
import HistoryControls from "../components/Timeline/HistoryControls.vue";
import StyleButton from "../components/Timeline/StyleButton.vue";
import SegmentControl from "../components/ui/SegmentControl.vue";
import Chevron from "../components/ui/Chevron.vue";
import DeleteButton from "../components/ui/DeleteButton.vue";
import { showDeleted } from "../composables/deleteToast";
import { asOneStep, groupHistory } from "../composables/canvasHistory";
import { deleteMotionCssVars } from "../lib/motion/deleteMotion";
import { prefersReducedMotion } from "../lib/timeline/spring";
import SplitPane from "../components/ui/SplitPane.vue";
import GroupMemberPane from "../components/Editor/GroupMemberPane.vue";
import GroupSummary from "../components/Editor/GroupSummary.vue";
import GroupImportOverlay from "../components/Editor/GroupImportOverlay.vue";
import PomodoroBuilderOverlay from "../components/Editor/PomodoroBuilderOverlay.vue";
import { useGroupCreateMethod } from "../composables/useGroupCreateMethod";
import { useGroupSandboxCamera } from "../composables/useGroupSandboxCamera";
import { useTemplates } from "../composables/useTemplates";
import { useGroupTemplates } from "../composables/useGroupTemplates";
import { useGroupMembers } from "../composables/useGroupMembers";
import { errorText } from "../composables/listStore";
import { CREATE_METHOD_OPTIONS, type CreateMethod } from "../composables/useCreateMethod";
import { useRightClickExit } from "../composables/useRightClickExit";
import { vGridBlock } from "../composables/gridPlacement";
import {
  isHomeTextEditTarget,
  peelCalOrCreate,
  registerCalBack,
} from "../lib/desktop/homeBack";
import {
  buildPomodoroRows,
  type PomodoroDraft,
} from "../lib/timeline/planMath";
import { dayRailSlots } from "../lib/timeline/railSlots";
import {
  GROUP_IMPORT_DURATION_MIN,
  GROUP_SPAN_DAYS,
  importStampOffset,
} from "../lib/timeline/group";
import type { GroupTemplate } from "../lib/models/types";

const route = useRoute();
const router = useRouter();
const { createMethod, setCreateMethod } =
  useGroupCreateMethod();
const { rightClickExit } = useRightClickExit();
const sandboxCamera = useGroupSandboxCamera();
const { dayPickActive, exitDayPick, jumpToAbs, animateJumpToAbs, focusedDay, jumpToDay } = sandboxCamera;
const railSlots = computed(() => dayRailSlots(focusedDay.value, GROUP_SPAN_DAYS));
const { templates, load: loadTemplates } = useTemplates();
const {
  groups,
  error: groupsError,
  load: loadGroups,
  rename: renameGroup,
  remove: removeGroup,
} = useGroupTemplates();
const {
  rows: members,
  end: appendAt,
  load: loadMembers,
  pruneIfEmpty: pruneGroupIfEmpty,
  insert: insertMember,
  addPomodoro,
} = useGroupMembers();
const canvasRef = ref<{ abortIncompleteCreate: () => boolean } | null>(null);
const importOpen = ref(false);
const builderOpen = ref(route.query.pomodoro === "1");
const builderFail = ref<string | null>(null);
const importEnabled = computed(() => templates.value.length > 0);

const group = ref<GroupTemplate | null>(null);
const selectedId = ref<number | null>(null);
const nameDraft = ref("");
const loadError = ref<string | null>(null);
const stampError = ref<string | null>(null);

let nameTimer: ReturnType<typeof setTimeout> | null = null;
let pruned = false;

const selectedMember = computed(
  () => members.value.find((m) => m.id === selectedId.value) ?? null,
);

// An undo can take the selected member away; the selection goes with it (V3.4 T63 Q9).
watch(selectedMember, (m) => {
  if (m == null && selectedId.value != null) selectedId.value = null;
});

function peelDayPick(): boolean {
  if (!dayPickActive.value) return false;
  exitDayPick();
  return true;
}

function groupIdFromRoute(): number | null {
  const id = Number(route.params.id);
  return Number.isFinite(id) && id > 0 ? id : null;
}

watch(groupIdFromRoute, async (id, _previous, onCleanup) => {
  if (route.name !== "library-group-sandbox") return;
  pruned = false;
  group.value = null;
  loadError.value = null;
  if (id == null) {
    await router.replace({ name: "library-groups" });
    return;
  }
  let active = true;
  onCleanup(() => { active = false; });
  await loadGroups();
  if (!active) return;
  if (groupsError.value) {
    loadError.value = groupsError.value;
    return;
  }
  const row = groups.value.find((g) => g.id === id);
  if (!row) {
    await router.replace({ name: "library-groups" });
    return;
  }
  try {
    await loadMembers(row.id);
  } catch (e) {
    if (active) loadError.value = errorText(e);
    return;
  }
  if (!active) return;
  group.value = row;
  nameDraft.value = row.name;
  if (route.query.pomodoro === "1") builderOpen.value = true;
}, { immediate: true });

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
  pruned = await pruneGroupIfEmpty(group.value.id);
  return pruned;
}

/**
 * While the trash's group is open, the name gives up the room it grows into, by a clip on the same
 * motion (T57 Update Q16): the layout never changes.
 */
const nameYields = ref(false);
const yieldMotion = ref<Record<string, string>>({});

function onDeleteOpen(open: boolean) {
  yieldMotion.value = deleteMotionCssVars(prefersReducedMotion());
  nameYields.value = open;
}

/** Delete lives on the group's page, not its Library row (V3.4 T55 Q2): the trash's tick, then back (T57). */
async function deleteGroup() {
  if (!group.value || pruned) return;
  const name = nameDraft.value.trim() || group.value.name;
  if (nameTimer) {
    clearTimeout(nameTimer);
    nameTimer = null;
  }
  pruned = true;
  await removeGroup(group.value.id);
  showDeleted(`Group “${name}”`);
  await router.push({ name: "library-groups" });
}

function goBack() {
  return router.push({ name: "library-groups" });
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
    const list = rows.map((row) => ({
      topic: row.topic,
      colour: row.colour,
      note: null,
      category_ids: [],
      offset_min: row.offset_min,
      duration_min: row.duration_min,
    }));
    const [first] = await asOneStep(groupHistory(group.value.id), { verb: "pomodoro" }, () => addPomodoro(list));
    closeBuilder();
    if (first) {
      selectedId.value = first.id;
      jumpToAbs(first.offset_min);
    }
  } catch (e) {
    builderFail.value = e instanceof Error ? e.message : String(e);
    console.error("Pomodoro create failed", e);
  }
}

async function onImportPick(templateId: number) {
  importOpen.value = false;
  if (!group.value) return;
  const tpl = templates.value.find((t) => t.id === templateId);
  if (!tpl) return;
  canvasRef.value?.abortIncompleteCreate();
  stampError.value = null;
  try {
    const offset = importStampOffset(members.value);
    const row = await asOneStep(groupHistory(group.value.id), { verb: "import", name: tpl.topic }, () =>
      insertMember({
        topic: tpl.topic,
        colour: tpl.colour,
        note: tpl.note,
        category_ids: tpl.category_ids,
        offset_min: offset,
        duration_min: GROUP_IMPORT_DURATION_MIN,
      }),
    );
    selectedId.value = row.id;
    jumpToAbs(row.offset_min);
  } catch (e) {
    stampError.value = e instanceof Error ? e.message : String(e);
    console.error("Import stamp failed", e);
  }
}

async function onMemberDeleted() {
  selectedId.value = null;
  if (await pruneIfEmpty()) await goBack();
}

onMounted(() => {
  registerCalBack(peelDayPick);
  void loadTemplates();
});

onUnmounted(() => {
  registerCalBack(null);
  if (nameTimer) clearTimeout(nameTimer);
});
</script>

<template>
  <section
    class="sandbox"
    @contextmenu="onContextMenu"
  >
    <!-- The band wraps at narrow widths; it stretches to whole squares so the split starts on a line (T25 CHK-7). -->
    <header v-grid-block class="sandbox-head">
      <button type="button" class="btn back" @click="goBack"><Chevron dir="left" />Groups</button>
      <template v-if="group">
        <input
          v-model="nameDraft"
          class="name"
          :class="{ 'name--yield': nameYields }"
          :style="yieldMotion"
          type="text"
          aria-label="Group name"
          @input="onNameInput"
          @blur="flushName"
        />
        <DeleteButton label="Delete group" align="end" @confirm="deleteGroup" @open="onDeleteOpen" />
        <StyleButton kind="sort" :history-key="groupHistory(group.id)" />
        <StyleButton kind="curve" :history-key="groupHistory(group.id)" />
        <HistoryControls :history-key="groupHistory(group.id)" />
        <SegmentControl
          :model-value="createMethod"
          :options="CREATE_METHOD_OPTIONS"
          label="Create method"
          @update:model-value="onPick"
        />
        <div class="import-wrap" data-pomodoro-builder>
          <button
            type="button"
            class="btn import-btn"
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
            class="btn import-btn"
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
        <p v-if="stampError" class="stamp-err error-line">{{ stampError }}</p>
      </template>
    </header>

    <SplitPane v-if="group" class="sandbox-split" gutter-label="Resize canvas and member pane">
      <template #main>
        <CanvasRailRow>
          <template #canvas>
            <GroupCanvas
              ref="canvasRef"
              :group-id="group.id"
              :members="members"
              :selected-id="selectedId"
              @select="selectedId = $event"
              @empty="selectedId = null"
              @deleted="onMemberDeleted"
            />
          </template>
          <template #rail>
            <DayRail
              :camera="sandboxCamera"
              :slots="railSlots"
              :callout="`Day ${focusedDay}`"
              label="Group day rail"
              current-aria="true"
              :is-focus="(day) => day === focusedDay"
              :jump-to="(day) => jumpToDay(day)"
            />
          </template>
        </CanvasRailRow>
      </template>
      <template #info>
        <GroupMemberPane
          v-if="selectedMember"
          :key="selectedMember.id"
          :member="selectedMember"
          @deleted="onMemberDeleted"
          @close="selectedId = null"
        />
        <GroupSummary
          v-else
          key="summary"
          :members="members"
          @select="onSummarySelect"
        />
      </template>
    </SplitPane>
    <p v-else-if="loadError" class="err error-line" role="alert">Couldn't load this group. {{ loadError }}</p>
  </section>
</template>

<style scoped src="../styles/shared/buttons.css"></style>
<style scoped>
.sandbox {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}
.sandbox-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--u-1);
  flex: 0 0 auto;
  margin-bottom: var(--gap);
  padding: var(--u-1) var(--pad);
  background: var(--color-surface);
}
.back {
  flex: 0 0 auto;
}
.name {
  flex: 1 1 auto;
  min-width: 0;
  height: var(--control-h);
  font: inherit;
  font-size: var(--size-body);
  font-weight: 700;
  color: var(--color-text);
  background: var(--color-bg);
  padding: 0 var(--u-1);
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  clip-path: inset(0 0 0 0 round var(--radius-control));
  transition: clip-path var(--del-out-ms, 0ms) var(--del-ease, linear);
}
/* The room the delete group grows into on the left (its cross and tick and their gap), so one
   unit stays between the name and the group (T57 Update Q16). */
.name--yield {
  clip-path: inset(0 calc(var(--control-h) * 2 + var(--u-1)) 0 0 round var(--radius-control));
  transition: clip-path var(--del-open-ms) var(--del-ease);
}
.segment {
  flex: 0 0 auto;
}
.import-wrap {
  position: relative;
  flex: 0 0 auto;
}
.import-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.stamp-err {
  flex: 1 1 100%;
  margin: 0;
}
.sandbox-split {
  flex: 1 1 auto;
}
.err {
  margin: var(--pad);
}
</style>
