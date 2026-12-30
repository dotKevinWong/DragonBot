import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Leaving a page with unsaved edits asks first. The tests run in Node, so window, document and the
// Navigation API are small stand-ins built on Node's own EventTarget.

const hook = vi.hoisted(() => ({ cleanups: [] as (() => void)[] }));
vi.mock("react", () => ({
  useEffect: (effect: () => (() => void) | undefined) => { const cleanup = effect(); if (cleanup) hook.cleanups.push(cleanup); },
}));

import { confirmLeave, guardLeaving, setUnsavedChanges } from "@/lib/unsaved-changes";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";

const ORIGIN = "https://dash.test";
const HERE = `${ORIGIN}/dashboard/server/1`;
const confirm = vi.fn((_question: string) => false);

let win: EventTarget & { navigation?: EventTarget };
/** The clicked element's enclosing link, as `target.closest("a[href]")` finds it. */
let link: { href: string; origin: string; target: string } | null;
let stop: () => void;

function setup(withNavigation = true) {
  win = Object.assign(new EventTarget(), {
    location: new URL(`${HERE}#welcome`),
    confirm,
    ...(withNavigation ? { navigation: new EventTarget() } : {}),
  });
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", Object.assign(new EventTarget(), { closest: () => link }));
  stop = guardLeaving();
}

beforeEach(() => {
  confirm.mockReset().mockReturnValue(false);
  setup();
  setUnsavedChanges(true);
});
afterEach(() => {
  stop();
  setUnsavedChanges(false);
  vi.unstubAllGlobals();
});

/** Clicks a link and returns whether the click was stopped. */
function click(href: string | null, extra: Record<string, unknown> = {}, target = ""): boolean {
  link = href === null ? null : { href, origin: new URL(href).origin, target };
  const e = Object.assign(new Event("click", { cancelable: true }), { button: 0, ...extra });
  document.dispatchEvent(e);
  return e.defaultPrevented;
}

function traverse(url: string, extra: Record<string, unknown> = {}, cancelable = true): boolean {
  const e = Object.assign(new Event("navigate", { cancelable }), { navigationType: "traverse", destination: { url, sameDocument: true }, ...extra });
  win.navigation!.dispatchEvent(e);
  return e.defaultPrevented;
}

function unload(): boolean {
  const e = new Event("beforeunload", { cancelable: true });
  win.dispatchEvent(e);
  return e.defaultPrevented;
}

describe("leaving with unsaved edits", () => {
  it("asks before following a link to another page, and stays on No", () => {
    expect(click(`${HERE}/schedules`)).toBe(true);
    expect(confirm).toHaveBeenCalledWith("You have unsaved changes. Leave without saving?");
    confirm.mockReturnValue(true);
    expect(click(`${HERE}/schedules`)).toBe(false);
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it("asks before Back and Forward, and stays on No", () => {
    expect(traverse(`${ORIGIN}/dashboard/profile`)).toBe(true);
    confirm.mockReturnValue(true);
    expect(traverse(`${ORIGIN}/dashboard/profile`)).toBe(false);
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it("has the browser ask before the tab closes, reloads or goes to another site", () => {
    expect(unload()).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
  });

  it("doesn't ask when the page stays or the browser will ask itself", () => {
    expect(click(null)).toBe(false);
    expect(click(`${HERE}#xp`)).toBe(false);
    expect(click("https://discord.com/x")).toBe(false);
    expect(click(`${HERE}/schedules`, {}, "_blank")).toBe(false);
    for (const key of ["metaKey", "ctrlKey", "shiftKey", "altKey"]) expect(click(`${HERE}/schedules`, { [key]: true })).toBe(false);
    expect(click(`${HERE}/schedules`, { button: 1 })).toBe(false);
    expect(traverse(`${HERE}#xp`)).toBe(false);
    expect(traverse(`${ORIGIN}/`, { destination: { url: `${ORIGIN}/`, sameDocument: false } })).toBe(false);
    expect(traverse(`${ORIGIN}/dashboard/profile`, { navigationType: "push" })).toBe(false);
    expect(traverse(`${ORIGIN}/dashboard/profile`, {}, false)).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
  });

  it("asks nothing without unsaved edits, or once stopped", () => {
    setUnsavedChanges(false);
    expect([click(`${HERE}/schedules`), traverse(`${ORIGIN}/dashboard/profile`), unload(), !confirmLeave()]).toEqual([false, false, false, false]);
    setUnsavedChanges(true);
    stop();
    expect([click(`${HERE}/schedules`), traverse(`${ORIGIN}/dashboard/profile`), unload()]).toEqual([false, false, false]);
    expect(confirm).not.toHaveBeenCalled();
  });

  it("works in a browser without the Navigation API", () => {
    stop();
    setup(false);
    expect(click(`${HERE}/schedules`)).toBe(true);
  });
});

describe("useUnsavedChanges", () => {
  it("guards the page while it is dirty, and clears up after", () => {
    stop();
    setUnsavedChanges(false);
    useUnsavedChanges(false);
    expect(hook.cleanups).toHaveLength(0);
    expect(unload()).toBe(false);

    useUnsavedChanges(true);
    expect(unload()).toBe(true);
    hook.cleanups.forEach((cleanup) => cleanup());
    expect(unload()).toBe(false);
    expect(confirmLeave()).toBe(true);
  });
});
