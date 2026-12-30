import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

// The profile page's unsaved-edits state. Effects do not run in renderToStaticMarkup, so the page's
// state is seeded through its useState calls, in order.

const seed = vi.hoisted(() => ({ values: [] as unknown[], dirty: [] as boolean[] }));

vi.mock("@/lib/use-unsaved-changes", () => ({ useUnsavedChanges: (dirty: boolean) => { seed.dirty.push(dirty); } }));
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: (init: unknown) => (seed.values.length > 0 ? [seed.values.shift(), () => {}] : actual.useState(init)),
  };
});

import ProfilePage from "@/app/dashboard/profile/page";

const SAVED = { name: "Sam", isVerified: false, updatedAt: "2026-01-01T00:00:00.000Z" };

function render(profile: unknown, saved: unknown): string {
  // profile, savedProfile, loading
  seed.values = [profile, saved, false];
  seed.dirty = [];
  return renderToStaticMarkup(createElement(ProfilePage));
}

describe("profile page", () => {
  it("asks before leaving, and shows the unsaved bar, only with unsaved edits", () => {
    expect(render(SAVED, SAVED)).not.toContain("you have unsaved changes");
    expect(seed.dirty).toEqual([false]);
    expect(render({ ...SAVED, name: "Alex" }, SAVED)).toContain("you have unsaved changes");
    expect(seed.dirty).toEqual([true]);
  });
});
