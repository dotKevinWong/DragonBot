// For the tests that press keys and look at the focus. jsdom has no layout, so it lacks scrolling and
// carets on screen, and it has no modal dialogs: the stand-ins below do what the HTML standard says for
// the parts the dashboard uses (the focus goes in on showModal and back on close).
import { cleanup, configure, render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import type { ReactNode } from "react";
import { afterEach, expect, vi } from "vitest";
import { Announcer } from "@/components/ui/announcer";
import { getAnnouncements } from "@/lib/announce";

configure({ asyncUtilTimeout: 5000 }); // slow CI machines

Element.prototype.scrollIntoView = () => {};
Range.prototype.getBoundingClientRect = () => new DOMRect();
window.scrollTo = () => {};
HTMLCanvasElement.prototype.getContext = () => null; // axe asks for one

const openedFrom = new WeakMap<HTMLDialogElement, HTMLElement | null>();
HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
  openedFrom.set(this, document.activeElement as HTMLElement | null);
  this.setAttribute("open", "");
  this.querySelector<HTMLElement>("button")!.focus();
};
HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
  this.removeAttribute("open");
  openedFrom.get(this)?.focus();
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Renders with the live regions, as app/layout.tsx does, and returns a user to press keys with. */
export function show(ui: ReactNode) {
  render(<>{ui}<Announcer /></>);
  return userEvent.setup();
}

/** Every text screen readers were given in this test file so far, oldest first. */
export function announced(): string[] {
  return getAnnouncements().map((a) => a.text);
}

export function focused(): HTMLElement {
  return document.activeElement as HTMLElement;
}

/**
 * Fails with each accessibility rule the page breaks, except colours, which need a real browser. The rule
 * that everything is in a landmark is about whole pages, so it needs `wholePage`. `except` names rules that
 * need the style sheet too.
 */
export async function expectNoAxeViolations({ wholePage = false, except = [] }: { wholePage?: boolean; except?: string[] } = {}): Promise<void> {
  const { violations } = await axe.run(document.body, { rules: { "color-contrast": { enabled: false }, region: { enabled: wholePage }, ...Object.fromEntries(except.map((rule) => [rule, { enabled: false }])) } });
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`)).toEqual([]);
}

/** A reply the test sends when it wants to. */
export function held(): { answer: Promise<unknown>; send: (reply: unknown) => void } {
  let send!: (reply: unknown) => void;
  const answer = new Promise<unknown>((resolve) => { send = resolve; });
  return { answer, send };
}

type Reply = unknown | ((init: RequestInit) => unknown);

/** Answers fetch from a table of "METHOD /path" keys with JSON or a Response, and returns the requests made. A reply that throws is a network error, and a promise is an answer that takes its time. */
export function mockApi(replies: Record<string, Reply>): { method: string; url: string; body: unknown }[] {
  const requests: { method: string; url: string; body: unknown }[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    const body = init.body ? JSON.parse(init.body as string) : undefined;
    if (method !== "GET") requests.push({ method, url, body });
    const reply = replies[`${method} ${url}`];
    if (reply === undefined) return new Response("{}", { status: 404 });
    const answer = await (typeof reply === "function" ? reply(body) : reply);
    return answer instanceof Response ? answer : Response.json(answer);
  });
  return requests;
}
