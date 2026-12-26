<script setup lang="ts">
import { ref } from "vue";
import { useGroupCreateMethod } from "../composables/useGroupCreateMethod";
import { useDatabase } from "../composables/useDatabase";
import Switch from "../components/ui/Switch.vue";
import SettingPreview from "../components/Timeline/SettingPreview.vue";
import SegmentControl from "../components/ui/SegmentControl.vue";
import DialogShell from "../components/ui/DialogShell.vue";
import {
  CREATE_METHOD_OPTIONS,
  useCreateMethod,
  type CreateMethod,
} from "../composables/useCreateMethod";
import { useReduceMotion } from "../composables/useReduceMotion";
import { CORNERS_OPTIONS, useCorners, type Corners } from "../composables/useCorners";
import { GAP_LIMIT_OPTIONS, hoursFromBox, useGapLimit } from "../composables/useGapLimit";
import { useRightClickExit } from "../composables/useRightClickExit";
import { useActivities } from "../composables/useActivities";
import { useCategories } from "../composables/useCategories";
import { useTemplates } from "../composables/useTemplates";
import { useGroupTemplates } from "../composables/useGroupTemplates";
import { usePlans } from "../composables/usePlans";
import { useGroupMembers } from "../composables/useGroupMembers";
import { errorText } from "../composables/listStore";
import { placeUnplacedLines } from "../composables/linePlacement";
import { clearAllHistories } from "../composables/canvasHistory";
import { useToasts } from "../composables/useToasts";
import { exportToast, importToast, transferFailedToast, type Reload } from "../composables/transferToasts";

import { exportToFile, importFromFile } from "../lib/sync/fileDialogs";
import { endSession } from "../composables/positionSession";
import type { ImportMode } from "../lib/sync/types";

const { createMethod: groupMethod, setCreateMethod: setGroupMethod } = useGroupCreateMethod();
const sections = ["Timeline", "Appearance", "Desktop", "Data and backup"] as const;

const methodPreview = ref<InstanceType<typeof SettingPreview>>();
const active = ref<typeof sections[number]>("Timeline");
const dbPath = useDatabase().path;
const { createMethod, setCreateMethod } = useCreateMethod();
const demo = ref<CreateMethod>(createMethod.value);
const { reduceMotion, setReduceMotion } = useReduceMotion();
const { corners, setCorners } = useCorners();
const { gapHours, setGapHours } = useGapLimit();
const { rightClickExit, setRightClickExit } = useRightClickExit();
const { refresh, select } = useActivities();
const { refresh: refreshCategories, error: categoriesError } = useCategories();
const { refresh: refreshTemplates, error: templatesError } = useTemplates();
const { refresh: refreshGroups, error: groupsError } = useGroupTemplates();
const { refresh: refreshPlans } = usePlans();
const { refresh: refreshMembers } = useGroupMembers();

const busy = ref(false);
const confirmReplace = ref(false);
const { show } = useToasts();

/** A failed save reverts the setting; a toast says so (V3.2 T50 Q7). */
function saveSetting(save: Promise<void>) {
  save.catch((e) =>
    show({ id: "setting-save", kind: "error", title: "Couldn't save the setting", description: errorText(e) }),
  );
}

function showMethod(method: CreateMethod) {
  demo.value = method;
  methodPreview.value?.play();
}

function onPick(method: CreateMethod, group = false) {
  showMethod(method);
  saveSetting(group ? setGroupMethod(method) : setCreateMethod(method));
}

function onCornersPick(mode: Corners) {
  saveSetting(setCorners(mode));
}

function onGapPick(hours: number) {
  saveSetting(setGapHours(hours));
}

/** The box as it is left, with what it was read as (V3.4 T80 Q22). */
function onGapBox(e: Event) {
  const box = e.target as HTMLInputElement;
  const hours = hoursFromBox(box.value, gapHours.value);
  box.value = hours === 0 ? "" : String(hours);
  if (hours !== gapHours.value) onGapPick(hours);
}

/**
 * Re-reads every store the import wrote around. Each list store keeps its own load error; the
 * member store throws, so its error is caught here. Activities and plans are Home's to report.
 */
async function reloadAfterImport(): Promise<Reload[]> {
  await select(null);
  clearAllHistories(); // the import wrote around the stores, so no step still holds (V3.4 T63 Q7)
  // An old (version 3) file brings rows without station columns; place them before the re-read (V3.4 T62).
  await placeUnplacedLines().catch((e: unknown) => console.error("Placing imported lines failed", e));
  const [, , , , , members] = await Promise.all([
    refresh(),
    refreshCategories(),
    refreshTemplates(),
    refreshGroups(),
    refreshPlans(),
    refreshMembers().then(
      () => null,
      (e: unknown) => errorText(e),
    ),
  ]);
  return [
    { part: "Tags", error: categoriesError.value },
    { part: "Templates", error: templatesError.value },
    { part: "Groups", error: groupsError.value },
    { part: "Group members", error: members },
  ];
}

async function onExport() {
  if (busy.value) return;
  busy.value = true;
  try {
    await endSession(); // held canvas moves reach the file (V3.4 T68 rule 8)
    show(exportToast(await exportToFile()));
  } catch (e) {
    show(transferFailedToast("Export", e));
  } finally {
    busy.value = false;
  }
}

async function runImport(mode: ImportMode) {
  if (busy.value) return;
  busy.value = true;
  try {
    await endSession();
    const result = await importFromFile(mode);
    show(importToast(result, result ? await reloadAfterImport() : []));
  } catch (e) {
    show(transferFailedToast("Import", e));
  } finally {
    busy.value = false;
  }
}

function onMergeImport() {
  void runImport("merge");
}

function onReplaceClick() {
  confirmReplace.value = true;
}

function cancelReplace() {
  confirmReplace.value = false;
}

function confirmReplaceImport() {
  confirmReplace.value = false;
  void runImport("replace");
}
</script>

<template>
  <section class="settings">
    <nav aria-label="Settings" class="panel-scroll">
      <h1>Settings</h1>
      <button v-for="section in sections" :key="section" :aria-pressed="section === active" class="btn" @click="active = section">{{ section }}</button>
    </nav>
    <div :key="active" class="options panel-scroll">
    <div v-if="active === 'Timeline'">

    <section class="card">
      <h2 class="card-title">Create method</h2>
      <p class="card-desc">
        Choose how to place new activities on each canvas. Existing activities keep their times.
      </p>
      <SettingPreview ref="methodPreview" :kind="demo" />
      <div class="choice"><h3>Home</h3>
      <SegmentControl
        :model-value="createMethod"
        :options="CREATE_METHOD_OPTIONS"
        label="Create method"
        @update:model-value="onPick"
      />
      </div>
      <div class="choice"><h3>Group editor</h3>
      <SegmentControl :model-value="groupMethod" :options="CREATE_METHOD_OPTIONS" label="Group create method"
        @update:model-value="onPick($event, true)" />
      </div>
      <div class="example-actions">
        <button class="btn" @click="showMethod('draw')">Show Draw</button>
        <button class="btn" @click="showMethod('precision')">Show Precision</button>
      </div>
    </section>

    <section class="card">
      <h2 class="card-title">Empty time</h2>
      <p class="card-desc">
        Choose the longest gap that should offer to add an activity.
      </p>
      <SettingPreview kind="gap" :hours="gapHours" />
      <div class="gap-row">
        <SegmentControl
          class="gap-choices"
          :model-value="gapHours"
          :options="GAP_LIMIT_OPTIONS"
          label="Longest empty time, in hours"
          @update:model-value="onGapPick"
        />
        <label class="gap-box">
          <input
            type="number"
            min="1"
            max="24"
            step="1"
            aria-label="Any whole number of hours, 1 to 24"
            :value="gapHours === 0 ? '' : gapHours"
            @change="onGapBox"
          />
          <span>hours</span>
        </label>
      </div>
    </section>

    </div>
    <div v-if="active === 'Appearance'">
    <section class="card">
      <h2 class="card-title">Motion</h2>
      <p class="card-desc">
        The app also follows your system’s reduced motion setting.
      </p>
      <SettingPreview kind="motion" />
      <div class="choice">Reduce motion<Switch label="Reduce motion" :model-value="reduceMotion" @update:model-value="saveSetting(setReduceMotion($event))" /></div>
      <p class="check-hint">
        Skip springs and fades to see the result immediately.
      </p>
    </section>

    <section class="card">
      <h2 class="card-title">Corners</h2>
      <p class="card-desc">
        Choose a circular arc or a smoother curve into the edge.
      </p>
      <SettingPreview kind="corners" :corners="corners" />
      <SegmentControl
        :model-value="corners"
        :options="CORNERS_OPTIONS"
        label="Corners"
        @update:model-value="onCornersPick"
      />
    </section>

    </div>
    <div v-if="active === 'Desktop'">
    <section class="card">
      <h2 class="card-title">Desktop</h2>
      <p class="card-desc">
        Mouse shortcuts on the Home screen (timeline and review panes).
      </p>
      <SettingPreview kind="exit" :exit-enabled="rightClickExit" />
      <div class="choice">Right-click exit<Switch label="Right-click exit" :model-value="rightClickExit" @update:model-value="saveSetting(setRightClickExit($event))" /></div>
      <p class="check-hint">
        Right-click once to close the calendar, cancel an unfinished activity or close the editor. Text fields keep their usual menu.
      </p>
    </section>

    </div>
    <div v-if="active === 'Data and backup'">
    <section class="card">
      <h2 class="card-title">Data</h2>
      <p class="card-desc">
        Export a backup or move your data to another device using a JSON file.
      </p>

      <div class="actions">
        <button
          type="button"
          class="btn emphasis"
          :disabled="busy"
          @click="onExport"
        >
          Export…
        </button>
        <button
          type="button"
          class="btn"
          :disabled="busy"
          @click="onMergeImport"
        >
          Import (merge)…
        </button>
        <button
          type="button"
          class="btn"
          :disabled="busy"
          @click="onReplaceClick"
        >
          Import (replace)…
        </button>
      </div>

      <ul class="hints">
        <li>
          If you edited on both devices since last export, the newer change per
          entry wins. Groups take the newer whole snapshot.
        </li>
        <li>
          Before importing, Desktop saves a database backup beside the file below. It keeps the latest five copies. Export to keep a separate copy.
        </li>
        <li>
          <strong>Replace</strong> removes local activities, Tags, Templates, Groups and Plans before loading the file. Your settings stay on this device.
        </li>
      </ul>
    </section>

    <section class="card">
      <h2 class="card-title">Database</h2>
      <p class="db-line">
        <span class="db-state">Connected</span>
        <span class="db-path">{{ dbPath }}</span>
      </p>
    </section>

    </div>
    </div>

    <DialogShell v-if="confirmReplace" title="Replace all local data?" @cancel="cancelReplace">
      <p>
        This replaces all activities, Tags, Templates, Groups and Plans on this device with the file’s contents. Your settings stay. Export a backup first if you need the current data.
      </p>
      <template #actions>
        <button type="button" class="btn" @click="cancelReplace">
          Cancel
        </button>
        <button
          type="button"
          class="btn danger"
          @click="confirmReplaceImport"
        >
          Replace &amp; import…
        </button>
      </template>
    </DialogShell>
  </section>
</template>

<style scoped src="../styles/shared/actions.css"></style>
<style scoped src="../styles/shared/card.css"></style>

<style scoped>
.settings {
  display: grid;
  grid-template-columns: calc(var(--list-width) - 2 * var(--side-gap)) minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  gap: var(--side-gap);
  padding: var(--side-gap);
  font-size: var(--size-body);
}
.settings nav {
  display: flex;
  flex-direction: column;
  gap: var(--gap);
  padding: var(--gap);
  background: var(--color-surface);
  border-radius: var(--radius-block);
  corner-shape: var(--corner-shape);
  overflow: auto;
}
.settings h1 { margin: var(--gap) var(--pad); font-size: var(--size-section); }
nav .btn { justify-content: flex-start; font-weight: 400; }
nav .btn[aria-pressed="true"] { background: var(--color-bg); font-weight: 700; }
.options { overflow: auto; min-width: 0; }
.options > div { width: min(100%, 616px); margin: 0 auto; }
.card { padding: var(--u-3); margin-bottom: var(--side-gap); width: 100%; }
.card:last-child { margin-bottom: 0; }
.card-title { font-size: var(--size-section); line-height: var(--lh-section); color: var(--color-text); text-transform: none; letter-spacing: normal; }
.options h3 { margin: 0; font-size: var(--size-body); }
.choice, .example-actions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--gap); }
.choice { justify-content: space-between; font-weight: 700; margin-top: var(--pad); }
.example-actions { justify-content: center; margin-top: var(--gap); }
.choice .segment { min-width: 184px; }
@media (max-width: 720px) {
  .settings { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); }
  .settings nav { flex-direction: row; overflow-x: auto; }
  .settings h1 { display: none; }
  nav .btn { flex-shrink: 0; padding-inline: var(--gap); }
}
.card-desc {
  margin: 0 0 var(--u-1);
  font-size: var(--size-body);
  color: var(--color-text-muted);
  line-height: var(--lh-prose);
}

.gap-row {
  flex-wrap: wrap;
  display: flex;
  align-items: center;
  gap: var(--u-2);
}

.gap-choices {
  flex: 1 1 auto;
}

.gap-box {
  display: flex;
  align-items: center;
  gap: var(--u-1);
  font-size: var(--size-body);
}

.check-hint {
  margin: var(--u-1) 0 0;
  font-size: var(--size-body);
  color: var(--color-text-muted);
  line-height: var(--lh-body);
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--u-1);
  margin-bottom: var(--u-1);
}

.gap-box input {
  background: var(--color-bg);
  color: var(--color-text);
  height: var(--control-h);
  padding: 0 var(--u-1);
  font: inherit;
  font-size: var(--size-body);
  font-weight: 700;
  border-radius: var(--radius-control); corner-shape: var(--corner-shape);
  cursor: pointer;
  line-height: var(--lh-body);
  corner-shape: var(--corner-shape);
}

.gap-box input {
  width: calc(var(--unit) * 7);
  font-variant-numeric: tabular-nums;
  cursor: text;
}

.hints li { margin-bottom: var(--gap); }
.hints {
  margin: var(--u-1) 0 0;
  padding-left: var(--u-2);
  font-size: var(--size-body);
  color: var(--color-text-muted);
  line-height: var(--lh-body);
}

.hints strong {
  color: var(--color-text);
}

/* What the old status bar said (T25 Q4). The UI mounts only after the database opened (main.ts). */
.db-line {
  display: flex;
  column-gap: var(--u-2);
  margin: 0;
  font-size: var(--size-body);
  line-height: var(--lh-body);
  color: var(--color-text);
}

.db-state {
  flex: 0 0 auto;
}

.db-path {
  flex: 1 1 auto;
  min-width: 0;
  word-break: break-all;
  color: var(--color-text-muted);
}

</style>
