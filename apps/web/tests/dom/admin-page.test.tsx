// @vitest-environment jsdom
// The bot owner's page of reused addresses, in each of its states.
import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminPage from "@/app/dashboard/admin/page";
import { expectNoAxeViolations, focused, held, mockApi, show } from "./helpers";

const nav = vi.hoisted(() => ({ notFound: vi.fn() }));
vi.mock("next/navigation", () => ({ notFound: nav.notFound }));
beforeEach(() => { nav.notFound.mockReset(); });

const URL = "GET /api/admin/verifications";
const STATS = {
  verifiedAccounts: 1200,
  mailboxes: 1199,
  reused: [{
    mailbox: "abc123@drexel.edu",
    accounts: [
      { discordId: "300000000000000001", name: "Ana", address: "abc123@drexel.edu", verifiedAt: "2026-01-02T12:00:00.000Z" },
      { discordId: "300000000000000002", name: null, address: "abc123+2@drexel.edu", verifiedAt: null },
    ],
  }],
};

describe("verifications page", () => {
  it("shows the totals, and each reused mailbox with its accounts", async () => {
    mockApi({ [URL]: STATS });
    show(<AdminPage />);
    const table = await screen.findByRole("table", { name: "Addresses used by more than one account" });
    const totals = screen.getAllByRole("definition").map((d) => d.textContent);
    expect(totals).toEqual(["1,200", "1,199", "1"]);
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Account", "Address as entered", "Verified"]);
    expect(within(table).getAllByRole("row").map((r) => [...r.children].map((c) => c.textContent))).toEqual([
      ["Account", "Address as entered", "Verified"],
      ["abc123@drexel.edu2 accounts"],
      ["Ana300000000000000001", "abc123@drexel.edu", "Jan 2, 2026"],
      ["Unknown name300000000000000002", "abc123+2@drexel.edu", "Unknown"],
    ]);
    expect(screen.getByText(/Only an account's latest address is stored/)).toBeTruthy();
    await expectNoAxeViolations();
  });

  it("says when no address is reused", async () => {
    mockApi({ [URL]: { verifiedAccounts: 3, mailboxes: 3, reused: [] } });
    show(<AdminPage />);
    expect(await screen.findByText("No address is used by more than one account.")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    await expectNoAxeViolations();
  });

  it("shows that it is loading", async () => {
    const reply = held();
    mockApi({ [URL]: () => reply.answer });
    show(<AdminPage />);
    expect(screen.getAllByText("Loading").length).toBeGreaterThan(0);
    reply.send(STATS);
    await screen.findByRole("table");
  });

  it.each([
    ["an error response", () => new Response("{}", { status: 500 })],
    ["a network error", () => { throw new TypeError("Failed to fetch"); }],
  ])("shows %s, and Try again loads once more", async (_name, fail) => {
    const replies: Record<string, unknown> = { [URL]: fail };
    mockApi(replies);
    const user = show(<AdminPage />);
    const retry = await screen.findByRole("button", { name: "Try again" });
    expect(screen.getAllByText("Failed to load.").length).toBeGreaterThan(0);
    expect(nav.notFound).not.toHaveBeenCalled();
    replies[URL] = STATS;
    await user.click(retry);
    await screen.findByRole("table");
    expect(focused().textContent).toBe("Verifications");
  });

  it("is the site's own 404 page for anyone who isn't the owner", async () => {
    nav.notFound.mockImplementation(() => { throw new Error("NEXT_HTTP_ERROR_FALLBACK;404"); });
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const { Component } = await import("react");
    class Boundary extends Component<{ children: React.ReactNode }, { failed: boolean }> {
      override state = { failed: false };
      static getDerivedStateFromError() { return { failed: true }; }
      override render() { return this.state.failed ? <p>the 404 page</p> : this.props.children; }
    }
    mockApi({});
    show(<Boundary><AdminPage /></Boundary>);
    expect(await screen.findByText("the 404 page")).toBeTruthy();
    expect(document.body.textContent).not.toContain("Verifications");
    consoleError.mockRestore();
  });
});
