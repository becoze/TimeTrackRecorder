// What a tag delete reaches (V3.4 T57 Q4): the bubble's warning when it reaches past the tag itself
// (nested tags go with it; activities lose it), and the toast's line after.

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The warning, or null when only the tag itself goes (no bubble). `used`: activities with it or a nested tag. */
export function tagDeleteReach(nested: number, used: number, templates = 0, members = 0): string | null {
  const parts: string[] = [];
  if (nested > 0) parts.push(`Deletes ${count(nested, "nested tag", "nested tags")}`);
  if (used > 0) parts.push(`${count(used, "activity loses", "activities lose")} this tag`);
  if (templates) parts.push(`${count(templates, "template loses", "templates lose")} this tag`);
  if (members) parts.push(`${count(members, "group member loses", "group members lose")} this tag`);
  return parts.length > 0 ? parts.join(" · ") : null;
}

/** The toast's line: `Tag “Work” and 2 nested tags`. */
export function tagDeletedText(name: string, nested: number): string {
  const tag = `Tag “${name}”`;
  return nested > 0 ? `${tag} and ${count(nested, "nested tag", "nested tags")}` : tag;
}
