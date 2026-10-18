import {
  createGroup,
  listLiveGroups,
  softDeleteGroup,
  updateGroupName,
} from "../lib/db/groups";
import type { GroupTemplate } from "../lib/models/types";
import { listStore } from "./listStore";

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

  async function rename(id: number, name: string): Promise<GroupTemplate> {
    const row = await updateGroupName(id, name);
    groups.value = groups.value.map((g) => (g.id === id ? row : g));
    return row;
  }

  async function remove(id: number): Promise<void> {
    await softDeleteGroup(id);
    groups.value = groups.value.filter((g) => g.id !== id);
  }

  return {
    groups,
    loading,
    error,
    refresh,
    load,
    create,
    rename,
    remove,
  };
}
