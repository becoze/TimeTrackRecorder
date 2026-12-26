import {
  createGroup,
  copyGroup,
  listAllLiveMembers,
  listLiveGroups,
  reorderGroups,
  softDeleteGroup,
  updateGroupName,
  type GroupDeleteMode,
} from "../lib/db/groups";
import type { GroupTemplate, GroupTemplateMember } from "../lib/models/types";
import { groupSpanMinutes } from "../lib/timeline/planMath";
import { formatRelStamp } from "../lib/timeline/relAxis";
import { formatDuration } from "../lib/review/daySummary";
import { listStore } from "./listStore";
import { withOrder } from "../lib/layout/listOrder";
import { clearHistory, groupHistory } from "./canvasHistory";
import { endSession } from "./positionSession";

export interface InsertableGroup {
  id: number;
  name: string;
  span: string;
  swatches: { colour: string; duration: number }[];
}

/** Library and Home show the first three AOs in time order, including repeated colours. */
export function groupSwatches(members: readonly GroupTemplateMember[]) {
  const result = new Map<number, InsertableGroup["swatches"]>();
  for (const m of [...members].sort((a, b) => a.offset_min - b.offset_min)) {
    const bars = result.get(m.group_id) ?? [];
    if (bars.length === 3) continue;
    bars.push({ colour: m.colour, duration: Math.max(1, m.duration_min) });
    result.set(m.group_id, bars);
  }
  return result;
}

const {
  rows: groups,
  loading,
  error,
  refresh,
  load,
} = listStore(listLiveGroups, "groups");

export function useGroupTemplates() {
  async function create(): Promise<GroupTemplate> {
    const row = await createGroup();
    groups.value = [...groups.value, row]; // new rows sort last
    return row;
  }

  async function copy(name: string, rows: Parameters<typeof copyGroup>[1]) {
    const row = await copyGroup(name, rows);
    groups.value = [...groups.value, row];
    return row;
  }

  async function rename(id: number, name: string): Promise<GroupTemplate> {
    const row = await updateGroupName(id, name);
    groups.value = groups.value.map((g) => (g.id === id ? row : g));
    return row;
  }

  async function remove(id: number, mode?: GroupDeleteMode): Promise<boolean> {
    await endSession(); // a member's held moves save before their group goes (V3.4 T68 check CHK-1)
    if (!(await softDeleteGroup(id, mode))) return false;
    groups.value = groups.value.filter((g) => g.id !== id);
    clearHistory(groupHistory(id)); // its sandbox's undo history goes with it (V3.4 T63 Q7)
    return true;
  }

  /** The Library's new order (V3.4 T55): one write, mirrored without a reload. */
  async function reorder(ids: number[]): Promise<void> {
    const stamp = await reorderGroups(ids);
    groups.value = withOrder(groups.value, ids, stamp);
  }

  /** A member write stamped these groups in the DB (`stamp`); mirror it without a reload. */
  function stampGroups(ids: number[], stamp: string) {
    const hit = new Set(ids);
    groups.value = groups.value.map((g) => (hit.has(g.id) ? { ...g, updated_at: stamp } : g));
  }

  /** Each live group's size for the Library row (V3.4 T55): "4 members · 3h 20m"; members read fresh. */
  async function sizes(snapshot?: Awaited<ReturnType<typeof listAllLiveMembers>>): Promise<Record<number, string>> {
    const members = snapshot ?? await listAllLiveMembers();
    return Object.fromEntries(
      groups.value.map((g) => {
        const own = members.filter((m) => m.group_id === g.id);
        const count = `${own.length} ${own.length === 1 ? "member" : "members"}`;
        return [g.id, own.length ? `${count} · ${formatRelStamp(groupSpanMinutes(own))}` : count];
      }),
    );
  }

  /** Groups that can be inserted on Home (live, with members) and their span label; members read fresh. */
  async function insertable(): Promise<InsertableGroup[]> {
    const [, members] = await Promise.all([load(), listAllLiveMembers()]);
    const previews = groupSwatches(members);
    return groups.value.flatMap((g) => {
      const swatches = previews.get(g.id);
      if (!swatches) return [];
      const minutes = groupSpanMinutes(members.filter(m => m.group_id === g.id));
      const span = minutes < 60 ? formatDuration(minutes) : formatRelStamp(minutes);
      return [{ id: g.id, name: g.name, span, swatches }];
    });
  }

  return {
    groups,
    loading,
    error,
    refresh,
    load,
    create,
    copy,
    allMembers: listAllLiveMembers,
    rename,
    remove,
    reorder,
    sizes,
    stampGroups,
    insertable,
  };
}
