import { describe, expect, it } from "vitest";
import { withNewerEdits } from "@/lib/saved-row";

describe("withNewerEdits", () => {
  it("takes the stored row, but for what was edited after the save was sent", () => {
    const sent = { a: 1, b: 1, c: 1, list: ["x"] };
    const stored = { a: 1, b: 2, c: 2, list: ["x", "y"], updatedAt: "now" };
    expect(withNewerEdits({ a: 5, b: 1, c: 5, list: ["x"] }, sent, stored)).toEqual({ a: 5, b: 2, c: 5, list: ["x", "y"], updatedAt: "now" });
  });

  it("gives the stored row, with its keys in its order, when nothing was edited since", () => {
    const stored = { b: 2, a: 1 };
    expect(JSON.stringify(withNewerEdits({ a: 1, b: 1 }, { a: 1, b: 1 }, stored))).toBe(JSON.stringify(stored));
  });

  it("keeps a whole group when one of its fields was edited", () => {
    const row = { month: 1, day: 1, name: "a" };
    expect(withNewerEdits({ ...row, day: 9 }, row, { month: 2, day: 2, name: "b" }, [["month", "day"]])).toEqual({ month: 1, day: 9, name: "b" });
  });
});
