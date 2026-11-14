// The Note stop's preview (V3.4 T59 Q9) and the band's colour names.
import { describe, expect, test } from "vitest";
import { notePreview } from "../../src/lib/timeline/notePreview";
import { colourName, COLOUR_CYCLE } from "../../src/lib/timeline/colourCycle";
import { dayGap } from "../../src/lib/time/datePicker";

describe("the note's preview", () => {
  test("Markdown marks off, lines joined, empty lines dropped", () => {
    const md = "# Parser rewrite\n\n**Focus** on the _parser_\n\n- [x] tests\n- [ ] `fixtures`\n> a [link](https://x.y)";
    expect(notePreview(md)).toBe("Parser rewrite · Focus on the parser · tests · fixtures · a link");
  });

  test("long notes end in an ellipsis; an empty note is empty", () => {
    expect(notePreview("a".repeat(200), 10)).toBe(`${"a".repeat(9)}…`);
    expect(notePreview("")).toBe("");
  });
});

describe("colour names and day gaps", () => {
  test("a swatch has its name, any case; others none", () => {
    expect(colourName(COLOUR_CYCLE[13])).toBe("Royal blue");
    expect(colourName("#4e4e4e")).toBe("Dark grey");
    expect(colourName("#123456")).toBeNull();
    expect(colourName(null)).toBeNull();
  });

  test("whole days between two dates, across a month", () => {
    expect(dayGap("2026-09-15", "2026-09-15")).toBe(0);
    expect(dayGap("2026-09-15", "2026-09-16")).toBe(1);
    expect(dayGap("2026-09-30", "2026-10-02")).toBe(2);
  });
});
