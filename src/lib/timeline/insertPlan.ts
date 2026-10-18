import { addMinutesIso } from "./planMath";

/** Each member's start and end when the group is placed with t = 0 at `origin` (UTC ISO). */
export function planOffsets<M extends { offset_min: number; duration_min: number }>(
  members: M[],
  origin: string,
): { member: M; start: string; end: string }[] {
  return members.map((member) => {
    const start = addMinutesIso(origin, member.offset_min);
    return { member, start, end: addMinutesIso(start, member.duration_min) };
  });
}

/**
 * The activity to select after inserting a group: the earliest offset, then the
 * lowest lane (no lane last), then member order. Returns its key.
 */
export function pickFirstPlaced<K>(
  placed: { key: K; offset: number; lane: number | null; sort: number }[],
): K {
  const earliest = Math.min(...placed.map((p) => p.offset));
  const [first] = placed
    .filter((p) => p.offset === earliest)
    .sort(
      (a, b) =>
        (a.lane ?? Number.MAX_SAFE_INTEGER) - (b.lane ?? Number.MAX_SAFE_INTEGER) ||
        a.sort - b.sort,
    );
  return first.key;
}
