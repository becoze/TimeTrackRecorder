// The Note stop's preview on the property editor's line (V3.4 T59 Q9): the note's first lines as
// plain text, its Markdown marks taken off (headings, lists, tasks, quotes, emphasis, code, links).

/** One line of Markdown as plain text. */
function plainLine(line: string): string {
  return line
    .replace(/^\s*#{1,6}\s+/, "")
    .replace(/^\s*>\s?/, "")
    .replace(/^\s*(?:[-*+]|\d+\.)\s+(?:\[[ xX]\]\s+)?/, "")
    .replace(/\]\([^)]*\)/g, "]")
    .replace(/!?\[|\]/g, "")
    .replace(/(\*\*|__|\*|_|~~|`)/g, "")
    .trim();
}

/** The note's text as one run of words, empty lines dropped, at most `max` characters (ending "…"). */
export function notePreview(md: string, max = 160): string {
  const text = md
    .split(/\r?\n/)
    .map(plainLine)
    .filter((l) => l.length > 0)
    .join(" · ");
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}
