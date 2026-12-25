import type { ActivityObject } from "../models/types";

export const nameModes = [
  { value: "contains", label: "Contains" },
  { value: "word", label: "Whole word" },
  { value: "exact", label: "Exact name" },
] as const;
export type NameMode = typeof nameModes[number]["value"];
export type HomeFilter = number | "uncategorized" | ReturnType<typeof nameFilter> | null;

/** One literal phrase. Underscores, hyphens and punctuation separate words in every script. */
export function nameFilter(name: string, mode: NameMode) {
  const literal = name.replace(/[.*+?^$()|[\]{}\\]/g, "\\$&");
  const word = "[\\p{L}\\p{N}]";
  const source = { contains: literal, word: "(?<!" + word + ")" + literal + "(?!" + word + ")", exact: "^" + literal + "$" };
  return { name, pattern: new RegExp(source[mode], "iu") };
}

export function matchHomeFilter(ao: ActivityObject, filter: HomeFilter): boolean {
  if (filter === null) return true;
  if (typeof filter === "number") return ao.category_ids.includes(filter);
  if (filter === "uncategorized") return ao.category_ids.length === 0;
  return filter.pattern.test(ao.topic);
}

interface NameEntry {
  label: string;
  count: number;
}

// Group letters the same way as the live /iu filter. Folding each letter avoids
// contextual final sigma. Check irregular conversions such as ß → SS before merging.
function foldLetter(letter: string): string {
  const lower = letter.toLowerCase();
  const folded = letter.toUpperCase().toLowerCase();
  if (lower === folded && lower.length === letter.length) return lower;
  const same = new RegExp("^" + letter + "$", "iu");
  if (same.test(folded)) return folded;
  return same.test(lower) ? lower : letter;
}

/** Group once per history change. The original spellings on activities are untouched. */
export function nameIndex(activities: Pick<ActivityObject, "topic">[]): NameEntry[] {
  const frequencies = new Map<string, number>();
  const names = new Map<string, NameEntry>();
  for (const { topic } of activities) {
    const key = topic.replace(/\p{Cased}/gu, foldLetter);
    const entry = names.get(key) ?? { label: topic, count: 0 };
    const n = (frequencies.get(topic) ?? 0) + 1;
    frequencies.set(topic, n);
    if (n > frequencies.get(entry.label)!) entry.label = topic;
    entry.count++;
    names.set(key, entry);
  }
  return [...names.values()].sort((a, b) => a.label.localeCompare(b.label));
}

export function namePreviews(names: NameEntry[], query: string) {
  const patterns = nameModes.map(mode => nameFilter(query, mode.value).pattern);
  return nameModes.map((mode, i) => {
    const entries = names.filter(entry => patterns[i].test(entry.label));
    // Show what this option adds over the next narrower one before filling any spare slots.
    const narrower = patterns[i + 1];
    const extra = narrower ? entries.filter(entry => !narrower.test(entry.label)).slice(0, 3) : [];
    const examples = [...new Set([...extra, ...entries.slice(0, 3)])].slice(0, 3);
    return { ...mode, entries, examples };
  });
}
