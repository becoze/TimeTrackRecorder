// One canvas host for Home and the sandbox (V3.4 T71, MF-83): what both canvases wired in their own
// copies, now once. Its order is pinned as both canvases had it at c715ca9: subscriptions at setup;
// on mount the canvas's pre-attach, the attach, the Sort / Curve runner, then the canvas's start; on
// unmount every registration undone, then the canvas's stop.
import { beforeEach, describe, expect, test, vi } from "vitest";
import { shallowRef } from "vue";
import { freshDb } from "../support/db";
import { canvasViewport, connectCanvas, useCanvasHost, type HostShell } from "../../src/composables/useCanvasHost";
import { HOME_HISTORY, clearAllHistories, groupHistory } from "../../src/composables/canvasHistory";
import { previewOf, runStyle, setStylePreview } from "../../src/composables/canvasStyles";
import { DELETE_TOAST } from "../../src/composables/deleteToast";
import { announcePresence } from "../../src/composables/rowPresence";
import { useActivities } from "../../src/composables/useActivities";
import { useCanvasHistory } from "../../src/composables/useCanvasHistory";
import { useToasts } from "../../src/composables/useToasts";
import type { StyleId } from "../../src/lib/timeline/canvasStyles";

const S = "2026-01-01T09:00:00.000Z";
const E = "2026-01-01T10:00:00.000Z";

/** A shell that logs what the host asks of it. */
function fakeShell(log: string[]): HostShell {
  const stylePreview = shallowRef<{ id: StyleId } | null>(null);
  return {
    attach: () => void log.push("attach"),
    rowsPresence: (c) => void log.push(`presence ${c.entered.join(",")}|${c.left.join(",")}`),
    runStyle: (id) => void log.push(`run ${id}`),
    setPreview: (id) => {
      log.push(`preview ${id}`);
      stylePreview.value = id ? { id } : null;
    },
    stylePreview,
  };
}

function rig(key = HOME_HISTORY, selected: number | null = 1) {
  const log: string[] = [];
  const deleted: [number, string][] = [];
  const host = connectCanvas(fakeShell(log), {
    historyKey: key,
    table: "activity",
    revealChanged: (ids) => void log.push(`reveal ${ids.join(",")}`),
    selectedId: () => selected,
    deleteRow: async (id, choice: string) => {
      deleted.push([id, choice]);
      if (choice === "fail") throw new Error("disk full");
    },
    beforeAttach: () => void log.push("beforeAttach"),
    start: () => void log.push("start"),
    stop: () => void log.push("stop"),
  });
  return { host, log, deleted };
}

beforeEach(async () => {
  await freshDb();
  clearAllHistories();
  await useActivities().select(null);
  await useActivities().refresh();
  useToasts().dismiss(DELETE_TOAST);
});

describe("connectCanvas", () => {
  test("mount: the canvas's pre-attach, the attach, then its start; the runner is there from the mount", () => {
    const { host, log } = rig();
    runStyle(HOME_HISTORY, "pack" as StyleId); // not mounted: no runner
    expect(log).toEqual([]);
    host.mount();
    expect(log).toEqual(["beforeAttach", "attach", "start"]);
    runStyle(HOME_HISTORY, "pack" as StyleId);
    setStylePreview(HOME_HISTORY, "metro" as StyleId);
    expect(previewOf(HOME_HISTORY)).toBe("metro");
    expect(log.slice(3)).toEqual(["run pack", "preview metro"]);
    host.unmount();
  });

  test("rows entering and leaving reach its shell from setup, under its key only", () => {
    const { host, log } = rig(groupHistory(4));
    announcePresence(groupHistory(4), { entered: [7] });
    announcePresence(HOME_HISTORY, { left: [8] });
    expect(log).toEqual(["presence 7|"]);
    host.unmount();
  });

  test("an undo on its canvas reveals the rows of its table; another canvas's undo, nothing", async () => {
    const home = rig();
    const other = rig(groupHistory(4));
    const row = await useActivities().create({ start_at: S, end_at: E, start_col: 0 });
    await useActivities().update(row.id, { topic: "Kept" });
    home.log.length = 0; // its entering (V3.4 T73)
    await useCanvasHistory().undo(HOME_HISTORY);
    expect(home.log).toEqual([`reveal ${row.id}`]);
    expect(other.log).toEqual([]);
    home.host.unmount();
    other.host.unmount();
  });

  test("unmount undoes every registration, then stops the canvas", async () => {
    const { host, log } = rig();
    host.mount();
    host.unmount();
    log.length = 0;
    runStyle(HOME_HISTORY, "pack" as StyleId);
    announcePresence(HOME_HISTORY, { entered: [7] });
    const row = await useActivities().create({ start_at: S, end_at: E, start_col: 0 });
    await useActivities().update(row.id, { topic: "Kept" });
    await useCanvasHistory().undo(HOME_HISTORY);
    expect(log).toEqual([]);
    expect(previewOf(HOME_HISTORY)).toBeNull();
  });

  test("the station menus' delete: the selected row by the canvas's action; none selected, nothing", async () => {
    const one = rig();
    one.host.onMenuDelete("all");
    expect(one.deleted).toEqual([[1, "all"]]);
    const none = rig(HOME_HISTORY, null);
    none.host.onMenuDelete("all");
    expect(none.deleted).toEqual([]);
    one.host.unmount();
    none.host.unmount();
  });

  test("a failed menu delete shows as an error toast", async () => {
    const { host } = rig();
    host.onMenuDelete("fail");
    await Promise.resolve();
    await Promise.resolve();
    expect(useToasts().toasts.value.find((t) => t.id === DELETE_TOAST)).toMatchObject({ kind: "error", title: "Delete failed", description: "disk full" });
    host.unmount();
  });
});

describe("the Vue side", () => {
  test("canvasViewport: the scroll box and canvas once the viewport is bound, none before", () => {
    const v = canvasViewport();
    expect([v.scrollEl.value, v.canvasEl.value]).toEqual([null, null]);
    const scroll = {} as HTMLElement;
    const canvas = {} as HTMLCanvasElement;
    v.host.value = { scrollEl: scroll, canvasEl: canvas };
    expect(v.scrollEl.value).toBe(scroll);
    expect(v.canvasEl.value).toBe(canvas);
  });

  test("useCanvasHost subscribes at the canvas's setup and returns the menus' delete", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {}); // its mount hooks, outside a component
    const log: string[] = [];
    const deleted: number[] = [];
    const { onMenuDelete } = useCanvasHost(fakeShell(log), {
      historyKey: groupHistory(9),
      table: "member",
      revealChanged: () => {},
      selectedId: () => 3,
      deleteRow: async (id) => void deleted.push(id),
      start: () => {},
    });
    announcePresence(groupHistory(9), { left: [5] });
    onMenuDelete(undefined);
    expect(log).toEqual(["presence |5"]);
    expect(deleted).toEqual([3]);
    vi.restoreAllMocks();
  });
});
