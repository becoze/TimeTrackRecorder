<script setup lang="ts">
import { ref } from "vue";
import { useDatabase } from "../composables/useDatabase";
import SegmentControl from "../components/ui/SegmentControl.vue";
import DialogShell from "../components/ui/DialogShell.vue";
import {
  CREATE_METHOD_OPTIONS,
  useCreateMethod,
  type CreateMethod,
} from "../composables/useCreateMethod";
import { useReduceMotion } from "../composables/useReduceMotion";
import { CORNERS_OPTIONS, useCorners, type Corners } from "../composables/useCorners";
import { useRightClickExit } from "../composables/useRightClickExit";
import { useActivities } from "../composables/useActivities";
import { useCategories } from "../composables/useCategories";
import { useTemplates } from "../composables/useTemplates";
import { useGroupTemplates } from "../composables/useGroupTemplates";
import { usePlans } from "../composables/usePlans";
import { useGroupMembers } from "../composables/useGroupMembers";
import { vGridBlock } from "../composables/gridPlacement";
import { exportToFile, importFromFile } from "../lib/sync/fileDialogs";
import type { ImportMode } from "../lib/sync/types";

const dbPath = useDatabase().path;
const { createMethod, setCreateMethod } = useCreateMethod();
const { reduceMotion, setReduceMotion } = useReduceMotion();
const { corners, setCorners } = useCorners();
const { rightClickExit, setRightClickExit } = useRightClickExit();
const { refresh, select } = useActivities();
const { refresh: refreshCategories } = useCategories();
const { refresh: refreshTemplates } = useTemplates();
const { refresh: refreshGroups } = useGroupTemplates();
const { refresh: refreshPlans } = usePlans();
const { refresh: refreshMembers } = useGroupMembers();

const busy = ref(false);
const status = ref<string | null>(null);
const statusKind = ref<"ok" | "err">("ok");
const confirmReplace = ref(false);

/** A failed save reverts the setting; say so in the status line. */
function saveSetting(save: Promise<void>) {
  save.catch((e) => setStatus(e instanceof Error ? e.message : String(e), "err"));
}

function onPick(method: CreateMethod) {
  saveSetting(setCreateMethod(method));
}

function onCornersPick(mode: Corners) {
  saveSetting(setCorners(mode));
}

function onReduceMotionChange(e: Event) {
  const checked = (e.target as HTMLInputElement).checked;
  saveSetting(setReduceMotion(checked));
}

function onRightClickExitChange(e: Event) {
  const checked = (e.target as HTMLInputElement).checked;
  saveSetting(setRightClickExit(checked));
}

function setStatus(message: string, kind: "ok" | "err") {
  status.value = message;
  statusKind.value = kind;
}

async function reloadAfterImport() {
  await select(null);
  await Promise.all([
    refresh(),
    refreshCategories(),
    refreshTemplates(),
    refreshGroups(),
    refreshPlans(),
    refreshMembers(),
  ]);
}

async function onExport() {
  if (busy.value) return;
  busy.value = true;
  status.value = null;
  try {
    const result = await exportToFile();
    if (!result) {
      setStatus("Export cancelled.", "ok");
      return;
    }
    setStatus(
      `Exported ${result.activityCount} activities, ${result.groupCount} groups to ${result.path}`,
      "ok",
    );
  } catch (e) {
    setStatus(e instanceof Error ? e.message : String(e), "err");
  } finally {
    busy.value = false;
  }
}

async function runImport(mode: ImportMode) {
  if (busy.value) return;
  busy.value = true;
  status.value = null;
  try {
    const result = await importFromFile(mode);
    if (!result) {
      setStatus("Import cancelled.", "ok");
      return;
    }
    await reloadAfterImport();
    const { stats } = result;
    const label = mode === "replace" ? "Replace" : "Merge";
    setStatus(
      `${label} import done — activities +${stats.activitiesInserted}/~${stats.activitiesUpdated}/skip ${stats.activitiesSkipped}; groups +${stats.groupsInserted}/~${stats.groupsUpdated}/skip ${stats.groupsSkipped}; plans +${stats.plansInserted}/~${stats.plansUpdated}/skip ${stats.plansSkipped}`,
      "ok",
    );
  } catch (e) {
    setStatus(e instanceof Error ? e.message : String(e), "err");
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
    <h1 v-grid-block>Settings</h1>

    <section v-grid-block class="card">
      <h2 class="card-title">Create method</h2>
      <p class="card-desc">
        How new activities are placed on the timeline. Does not change existing
        blocks.
      </p>
      <SegmentControl
        :model-value="createMethod"
        :options="CREATE_METHOD_OPTIONS"
        label="Create method"
        @update:model-value="onPick"
      />
      <ul class="hints">
        <li>
          <strong>Draw</strong> — click-drag a line, or click for a dot.
        </li>
        <li>
          <strong>Precision</strong> — place start, then end, with a ghost dot
          and live time label.
        </li>
      </ul>
    </section>

    <section v-grid-block class="card">
      <h2 class="card-title">Motion</h2>
      <p class="card-desc">
        Springs, page fades, and calendar motion. Also respects the system
        “prefer reduced motion” setting.
      </p>
      <label class="check-row">
        <input
          type="checkbox"
          :checked="reduceMotion"
          @change="onReduceMotionChange"
        />
        <span>Reduce motion</span>
      </label>
      <p class="check-hint">
        When on, page navigation and other animations show the final state
        immediately (no fade or spring).
      </p>
    </section>

    <section v-grid-block class="card">
      <h2 class="card-title">Corners</h2>
      <p class="card-desc">
        The corner of cards, pop-ups and buttons. Round is a circular arc;
        Squircle eases into the edge.
      </p>
      <SegmentControl
        :model-value="corners"
        :options="CORNERS_OPTIONS"
        label="Corners"
        @update:model-value="onCornersPick"
      />
    </section>

    <section v-grid-block class="card">
      <h2 class="card-title">Desktop</h2>
      <p class="card-desc">
        Mouse shortcuts on the Home screen (timeline and review panes).
      </p>
      <label class="check-row">
        <input
          type="checkbox"
          :checked="rightClickExit"
          @change="onRightClickExitChange"
        />
        <span>Right-click exit</span>
      </label>
      <p class="check-hint">
        When on, right-click on Home peels calendar, cancels an unfinished
        create, or closes the editor — one layer at a time. Text fields keep
        the system menu for copy/paste.
      </p>
    </section>

    <section v-grid-block class="card">
      <h2 class="card-title">Data</h2>
      <p class="card-desc">
        Manual backup and sync between devices. No login — move the JSON file
        yourself (USB, email, cloud folder).
      </p>

      <div class="actions">
        <button
          type="button"
          class="btn primary"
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
          Export before importing if you want a backup of this device.
        </li>
        <li>
          <strong>Replace</strong> wipes local activities / categories /
          templates / groups, then loads the file. Settings (e.g. create method)
          are kept.
        </li>
      </ul>

      <p
        v-if="status"
        class="status"
        :class="statusKind === 'err' ? 'status-err' : 'status-ok'"
        role="status"
      >
        {{ status }}
      </p>
    </section>

    <section v-grid-block class="card">
      <h2 class="card-title">Database</h2>
      <p class="db-line">
        <span class="db-state">DB connected</span>
        <span class="db-path">{{ dbPath }}</span>
      </p>
    </section>

    <DialogShell v-if="confirmReplace" title="Replace all local data?" @cancel="cancelReplace">
      <p>
        This deletes activities, categories, and templates on this device,
        then imports the file. Create-method and other settings stay.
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

<style scoped src="../styles/shared/card.css"></style>

<style scoped>
.settings {
  max-width: 36rem;
  padding: var(--pad) var(--pad) var(--u-3);
  position: relative;
}

.settings h1 {
  margin: 0 0 var(--gap);
  font-size: var(--size-page);
  font-weight: 700;
  line-height: var(--lh-page);
}

.card-desc {
  margin: 0 0 var(--u-1);
  font-size: var(--size-body);
  color: var(--color-text-muted);
  line-height: var(--lh-prose);
}

.check-row {
  display: flex;
  align-items: center;
  gap: var(--u-1);
  font-size: var(--size-body);
  font-weight: 700;
  color: var(--color-text);
  cursor: pointer;
  user-select: none;
}

.check-row input {
  width: 1rem;
  height: 1rem;
  accent-color: var(--color-accent);
  cursor: pointer;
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

.btn {
  background: var(--color-bg);
  color: var(--color-text);
  height: var(--control-h);
  padding: 0 var(--u-1);
  font: inherit;
  font-size: var(--size-body);
  font-weight: 700;
  border-radius: var(--radius-control);
  cursor: pointer;
  line-height: var(--lh-body);
  corner-shape: var(--corner-shape);
}

.btn:hover:not(:disabled) {
  background: var(--color-border);
}

.btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

/* Solid fills keep their colour on hover (the .btn hover above would swap it) and fade to 85%. */
.btn.primary,
.btn.primary:hover:not(:disabled) {
  background: var(--color-accent);
  color: var(--color-on-accent);
}

.btn.danger,
.btn.danger:hover:not(:disabled) {
  background: var(--color-danger);
  color: var(--color-on-red);
}

.btn.primary:hover:not(:disabled),
.btn.danger:hover:not(:disabled) {
  opacity: 0.85;
}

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

.status {
  margin: var(--u-1) 0 0;
  font-size: var(--size-body);
  line-height: var(--lh-body);
  word-break: break-all;
}

.status-ok {
  color: var(--color-text);
}

.status-err {
  padding-left: 8px;
  border-left: 2px solid var(--color-danger);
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
