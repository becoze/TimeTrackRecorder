import type { ActivityObject } from "../models/types";

export type HomeFilter = number | "uncategorized" | `topic:${string}` | null;

export function matchHomeFilter(ao: ActivityObject, filter: HomeFilter): boolean {
  if (filter === null) return true;
  if (typeof filter === "number") return ao.category_ids.includes(filter);
  if (filter === "uncategorized") return ao.category_ids.length === 0;
  return ao.topic === filter.slice("topic:".length);
}
