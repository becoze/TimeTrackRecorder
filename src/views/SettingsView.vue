<script setup lang="ts">
import { ref } from "vue";
import { useDatabase } from "../composables/useDatabase";
import {
  useCreateMethod,
  type CreateMethod,
} from "../composables/useCreateMethod";
import { useReduceMotion } from "../composables/useReduceMotion";
import { useRightClickExit } from "../composables/useRightClickExit";
import { useActivities } from "../composables/useActivities";
import { useCategories } from "../composables/useCategories";
import { useTemplates } from "../composables/useTemplates";
import { useGroupTemplates } from "../composables/useGroupTemplates";
import { usePlans } from "../composables/usePlans";
import { useGroupMembers } from "../composables/useGroupMembers";
import { exportToFile, importFromFile } from "../lib/sync/fileDialogs";
import type { ImportMode } from "../lib/sync/types";

const dbPath = useDatabase().path;
const { createMethod, setCreateMethod } = useCreateMethod();
const { reduceMotion, setReduceMotion } = useReduceMotion();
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
    <h1>Settings</h1>

    <section class="card">
      <h2 class="card-title">Create method</h2>
      <p class="card-desc">
        How new activities are placed on the timeline. Does not change existing
        blocks.
      </p>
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

    <section class="card">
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

    <section class="card">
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

    <section class="card">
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
          class="btn danger"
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

    <section class="card">
      <h2 class="card-title">Database</h2>
      <p class="mono">{{ dbPath ?? "not connected" }}</p>
    </section>

    <div
      v-if="confirmReplace"
      class="overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="replace-title"
    >
      <div class="dialog">
        <h3 id="replace-title">Replace all local data?</h3>
        <p>
          This deletes activities, categories, and templates on this device,
          then imports the file. Create-method and other settings stay.
        </p>
        <div class="dialog-actions">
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
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.settings {
  max-width: 36rem;
  position: relative;
}

.settings h1 {
  margin: 0 0 var(--space-4);
  font-size: 1.25rem;
  font-weight: 600;
}

.card {
  margin: 0 0 var(--space-4);
  padding: var(--space-4);
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
}

.card-title {
  margin: 0 0 var(--space-2);
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--color-text-muted);
}

.card-desc {
  margin: 0 0 var(--space-3);
  font-size: 13px;
  color: var(--color-text-muted);
  line-height: 1.45;
}

.check-row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-size: 13px;
  font-weight: 600;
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
  margin: var(--space-2) 0 0;
  font-size: 12px;
  color: var(--color-text-muted);
  line-height: 1.4;
}

.segment {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  overflow: hidden;
  background: var(--color-bg);
}

.segment-btn {
  border: none;
  background: transparent;
  padding: var(--space-2) var(--space-3);
  font: inherit;
  font-size: 13px;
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

.segment-btn:hover:not(.active) {
  background: var(--color-surface);
  color: var(--color-text);
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-bottom: var(--space-3);
}

.btn {
  border: 1px solid var(--color-border);
  background: var(--color-bg);
  color: var(--color-text);
  padding: var(--space-2) var(--space-3);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  border-radius: var(--radius-sm);
  cursor: pointer;
}

.btn:hover:not(:disabled) {
  background: var(--color-surface);
}

.btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.btn.primary {
  background: var(--color-accent);
  border-color: var(--color-accent);
  color: #fff;
}

.btn.primary:hover:not(:disabled) {
  background: var(--color-accent-hover);
  border-color: var(--color-accent-hover);
}

.btn.danger {
  color: #9b2c2c;
  border-color: #e2b6b6;
}

.btn.danger:hover:not(:disabled) {
  background: #fdf2f2;
}

.hints {
  margin: var(--space-3) 0 0;
  padding-left: 1.1em;
  font-size: 12px;
  color: var(--color-text-muted);
  line-height: 1.5;
}

.hints strong {
  color: var(--color-text);
}

.status {
  margin: var(--space-3) 0 0;
  font-size: 12px;
  line-height: 1.4;
  word-break: break-all;
}

.status-ok {
  color: var(--color-text);
}

.status-err {
  color: #9b2c2c;
}

.mono {
  margin: 0;
  font-family: var(--font-mono);
  font-size: 12px;
  word-break: break-all;
  color: var(--color-text);
}

.overlay {
  position: fixed;
  inset: 0;
  background: rgba(26, 29, 36, 0.35);
  display: grid;
  place-items: center;
  z-index: 50;
  padding: var(--space-4);
}

.dialog {
  width: min(24rem, 100%);
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: var(--space-4);
  box-shadow: 0 8px 24px rgba(26, 29, 36, 0.12);
}

.dialog h3 {
  margin: 0 0 var(--space-2);
  font-size: 1rem;
  font-weight: 600;
}

.dialog p {
  margin: 0 0 var(--space-4);
  font-size: 13px;
  color: var(--color-text-muted);
  line-height: 1.45;
}

.dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
}
</style>
