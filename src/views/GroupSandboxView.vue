<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { onBeforeRouteLeave, useRoute, useRouter } from "vue-router";
import { reopenPlans } from "./library/collection";
import GroupCanvas from "../components/Timeline/GroupCanvas.vue";
import DayRail from "../components/Timeline/DayRail.vue";
import CanvasRailRow from "../components/Timeline/CanvasRailRow.vue";
import CanvasWorkspace from "../components/Timeline/CanvasWorkspace.vue";
import Icon from "../components/ui/Icon.vue";
import DialogShell from "../components/ui/DialogShell.vue";
import { pomodoroSetting } from "../composables/pomodoroSetting";
import { useCategories } from "../composables/useCategories";
import SegmentControl from "../components/ui/SegmentControl.vue";
import Chevron from "../components/ui/Chevron.vue";
import DeleteButton from "../components/ui/DeleteButton.vue";
import { showDeleted } from "../composables/deleteToast";
import { asOneStep, groupHistory } from "../composables/canvasHistory";
import { deleteMotionCssVars } from "../lib/motion/deleteMotion";
import { prefersReducedMotion } from "../lib/timeline/spring";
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
import {
  isHomeTextEditTarget,
  peelCalOrCreate,
  registerCalBack,
} from "../lib/desktop/homeBack";
import type { PomodoroRow } from "../lib/timeline/planMath";
import { dayRailSlots } from "../lib/timeline/railSlots";
import {
  GROUP_IMPORT_DURATION_MIN,
  GROUP_SPAN_DAYS,
  memberTiming,
} from "../lib/timeline/group";
import type { GroupTemplate, GroupTemplateMember } from "../lib/models/types";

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
  preview,
} = useGroupMembers();
const canvasRef = ref<InstanceType<typeof GroupCanvas>>();
const savedSummary = ref<InstanceType<typeof GroupSummary>["$props"]["saved"]>();
const { load: loadCategories } = useCategories();
const home = route.query.from === "home";
const busy = ref(false);
const previewRows = ref<PomodoroRow[]>([]);
const dirty = ref(false);
const ask = ref<((discard: boolean) => void) | null>(null);
const builderOpen = ref(route.query.pomodoro === "1");
const builderFail = ref<string | null>(null);
const canvasMembers = computed<GroupTemplateMember[]>(() => {
  if (!builderOpen.value || !group.value || !previewRows.value.length) return members.value;
  const group_id = group.value.id;
  return [...members.value, ...preview(previewRows.value).map((m, i) => ({
    ...m, id: -1 - i, uuid: "preview-" + i, group_id, sort_order: null, updated_at: "", deleted_at: null, turn_min: null,
  }))];
});

const group = ref<GroupTemplate | null>(null);
const muted = ref<Set<number>>();
const hovered = ref<number | null>(null);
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
    await Promise.all([loadMembers(row.id), loadTemplates(), loadCategories()]);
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
  if (!group.value || pruned || !(await canLeavePreview())) return;
  dirty.value = false;
  const name = nameDraft.value.trim() || group.value.name;
  if (nameTimer) {
    clearTimeout(nameTimer);
    nameTimer = null;
  }
  try {
    await removeGroup(group.value.id);
    pruned = true;
  } catch (e) {
    stampError.value = errorText(e);
    return;
  }
  showDeleted(`Group “${name}”`);
  await goBack();
}

function goBack() {
  return router.push(home ? { name: "home" } : { name: "library-groups" });
}

onBeforeRouteLeave(async (to, from) => {
  if (
    to.name === from.name &&
    String(to.params.id) === String(from.params.id)
  ) {
    return;
  }
  if (!(await canLeavePreview())) return false;
  await flushName();
  await pruneIfEmpty();
  reopenPlans.value = home && to.name === "home";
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

function canLeavePreview() {
  if (busy.value || ask.value) return false;
  if (!dirty.value) return true;
  return new Promise<boolean>(resolve => { ask.value = resolve; });
}

function answer(discard: boolean) {
  ask.value?.(discard);
  ask.value = null;
}

function closeBuilder() {
  previewRows.value = [];
  dirty.value = false;
  builderFail.value = null;
  builderOpen.value = false;
}

async function toggleBuilder() {
  if (builderOpen.value) {
    if (await canLeavePreview()) closeBuilder();
    return;
  }
  canvasRef.value?.abortIncompleteCreate();
  builderOpen.value = true;
  showPreviewStart(appendAt.value);
}

function showPreviewStart(start: number) {
  const { viewportHeight, yAtAbs, absAtY } = sandboxCamera;
  animateJumpToAbs(absAtY(yAtAbs(start) + viewportHeight.value * 0.375));
}

function onPreview(rows: PomodoroRow[], changed: boolean) {
  const prior = previewRows.value[0]?.offset_min;
  dirty.value = changed;
  previewRows.value = rows;
  if (changed && rows.length && prior !== rows[0].offset_min) showPreviewStart(rows[0].offset_min);
}

function onSummarySelect(id: number) {
  selectedId.value = id;
  const member = members.value.find((m) => m.id === id);
  if (member) animateJumpToAbs(member.offset_min);
}

async function onPomodoroCreate(list: PomodoroRow[], settings: string) {
  if (!group.value || busy.value) return;
  busy.value = true;
  builderFail.value = null;
  try {
    const [first] = await asOneStep(groupHistory(group.value.id), { verb: "pomodoro" }, () => addPomodoro(list));
    try { await pomodoroSetting.set(settings); }
    catch { stampError.value = "Created the routine, but could not remember its settings."; }
    closeBuilder();
    if (first) {
      selectedId.value = first.id;
      jumpToAbs(first.offset_min);
    }
  } catch (e) {
    builderFail.value = e instanceof Error ? e.message : String(e);
    console.error("Pomodoro create failed", e);
  } finally { busy.value = false; }
}

async function onImportPick(templateId: number, at?: { x: number; y: number }) {
  if (!group.value || builderOpen.value || busy.value) return;
  const drop = at ? canvasRef.value?.dropPoint(at.x, at.y) : undefined;
  if (at && !drop) return;
  const tpl = templates.value.find((t) => t.id === templateId);
  if (!tpl) return;
  canvasRef.value?.abortIncompleteCreate();
  stampError.value = null;
  const timing = memberTiming(drop?.offset ?? appendAt.value, tpl.duration_min ?? GROUP_IMPORT_DURATION_MIN);
  if (!timing) {
    stampError.value = "Place the whole activity between 0h and the end of Day 7.";
    return;
  }
  busy.value = true;
  try {
    const row = await asOneStep(groupHistory(group.value.id), { verb: "import", name: tpl.topic }, () =>
      insertMember({
        topic: tpl.topic,
        colour: tpl.colour,
        note: tpl.note,
        category_ids: tpl.category_ids,
        ...timing,
        start_col: drop?.col,
      }),
    );
    selectedId.value = row.id;
    if (!drop) animateJumpToAbs(row.offset_min);
  } catch (e) {
    stampError.value = e instanceof Error ? e.message : String(e);
  } finally { busy.value = false; }
}

function onMemberDeleted() {
  selectedId.value = null;
}

onMounted(() => {
  registerCalBack(peelDayPick);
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
    <Teleport to="#toolbar-actions">
      <div class="sandbox-head">
        <button type="button" class="btn back" @click="goBack"><Chevron dir="left" />{{ home ? 'Home' : 'Groups' }}</button>
        <button v-if="group" type="button" class="btn" data-pomodoro-builder :aria-expanded="builderOpen" @click="toggleBuilder">
          <Icon name="timer" />{{ builderOpen ? "Close preview" : "Create Pomodoro" }}
        </button>
      </div>
    </Teleport>
    <Teleport to="#toolbar-context">
      <div v-if="group" class="group-name">
        <input
          v-model="nameDraft"
          class="name"
          :title="nameDraft"
          :class="{ 'name--yield': nameYields }"
          :style="yieldMotion"
          type="text"
          aria-label="Group name"
          @input="onNameInput"
          @blur="flushName"
        />
        <DeleteButton look="bare" label="Delete group" align="end" within=".group-name" @confirm="deleteGroup" @open="onDeleteOpen" />
      </div>
    </Teleport>
    <p v-if="stampError" class="stamp-err error-line" role="alert">{{ stampError }}</p>

    <DialogShell v-if="ask" title="Discard this Pomodoro preview?" @cancel="answer(false)">
      Your saved Group will stay as it is.
      <template #actions>
        <button class="btn" @click="answer(false)">Keep editing</button>
        <button class="btn danger" @click="answer(true)">Discard</button>
      </template>
    </DialogShell>
    <CanvasWorkspace v-if="group" class="workspace" :group-key="groupHistory(group.id)" gutter-label="Resize canvas and member pane">
      <template #list="{ compact }">
        <GroupImportOverlay class="journey" :templates="templates" :disabled="busy || builderOpen" @pick="onImportPick">
          <SegmentControl v-if="!compact" :model-value="createMethod" :options="CREATE_METHOD_OPTIONS" label="Create method" @update:model-value="onPick" />
          <button v-else class="btn method" title="Switch between Draw and Precision" @click="onPick(CREATE_METHOD_OPTIONS.find(o => o.value !== createMethod)!.value)">{{ createMethod }}</button>
        </GroupImportOverlay>
      </template>
      <template #main>
        <CanvasRailRow>
          <template #canvas>
            <GroupCanvas
              ref="canvasRef"
              :group-id="group.id"
              :members="canvasMembers"
              :preview="builderOpen"
              :muted="selectedMember || builderOpen ? undefined : muted"
              :hovered="selectedMember || builderOpen ? null : hovered"
              :selected-id="builderOpen ? null : selectedId"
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
        <PomodoroBuilderOverlay v-if="builderOpen" :append-at="appendAt" :fail="builderFail" :busy="busy"
          @preview="onPreview" @close="toggleBuilder" @create="onPomodoroCreate" />
        <GroupMemberPane
          v-else-if="selectedMember"
          :key="selectedMember.id"
          :member="selectedMember"
          @show="animateJumpToAbs(selectedMember!.offset_min)"
          @deleted="onMemberDeleted"
          @close="selectedId = null"
        />
        <GroupSummary
          v-else
          key="summary" :saved="savedSummary"
          @remember="savedSummary = $event"
          :members="members"
          @select="onSummarySelect"
          @highlight="(ids, id) => { muted = ids; hovered = id }"
        />
      </template>
    </CanvasWorkspace>
    <p v-else-if="loadError" class="err error-line" role="alert">Couldn't load this group. {{ loadError }}</p>
  </section>
</template>

<style scoped src="../styles/shared/actions.css"></style>
<style scoped>
.sandbox {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  position: relative;
}
.sandbox-head, .group-name { display: flex; align-items: center; gap: var(--gap); }
.group-name { width: min(30vw, 368px); max-width: 100%; --control-h: var(--action-h); }
.name { text-align: center; }
.sandbox-head .btn { padding-inline: var(--gap); }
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
.method { align-self: center; text-transform: capitalize; }
.stamp-err { position: absolute; top: var(--gap); left: 25%; z-index: 6; background: var(--color-surface); padding: var(--gap); }
.err {
  margin: var(--pad);
}
</style>
