// What a tag delete reaches (V3.4 T57 Q4): the bubble's warning and the toast's line.
import { describe, expect, test } from "vitest";
import { tagDeletedText, tagDeleteReach } from "../../src/lib/categories/deleteReach";

describe("a tag delete's reach", () => {
  test("only the tag itself: no warning", () => {
    expect(tagDeleteReach(0, 0)).toBeNull();
    expect(tagDeleteReach(0, 0, 1, 2)).toBe("1 template loses this tag · 2 group members lose this tag");
  });

  test("nested tags, used activities, or both, counted", () => {
    expect(tagDeleteReach(2, 0)).toBe("Deletes 2 nested tags");
    expect(tagDeleteReach(0, 1)).toBe("1 activity loses this tag");
    expect(tagDeleteReach(1, 12)).toBe("Deletes 1 nested tag · 12 activities lose this tag");
  });

  test("the toast names the tag and what went with it", () => {
    expect(tagDeletedText("Health", 0)).toBe("Tag “Health”");
    expect(tagDeletedText("Work", 2)).toBe("Tag “Work” and 2 nested tags");
  });
});
