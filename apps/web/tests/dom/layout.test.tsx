// @vitest-environment jsdom
// The dashboard's shell: landmarks, the skip button and the mobile menu.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import DashboardLayout from "@/app/dashboard/layout";
import PublicLeaderboardPage from "@/app/leaderboard/[guildId]/page";
import { expectNoAxeViolations, focused, mockApi, show } from "./helpers";

const path = vi.hoisted(() => ({ current: "/dashboard/server/222222222222222222" }));
vi.mock("next/navigation", () => ({ usePathname: () => path.current, useParams: () => ({ guildId: "222222222222222222" }) }));

const button = (name: string | RegExp) => screen.getByRole("button", { name });
let wide: { matches: boolean; change?: (e: { matches: boolean }) => void };
beforeEach(() => {
  path.current = "/dashboard/server/222222222222222222";
  wide = { matches: false };
  vi.stubGlobal("matchMedia", () => ({
    matches: wide.matches,
    addEventListener: (_type: string, listener: (e: { matches: boolean }) => void) => { wide.change = listener; },
    removeEventListener: () => { wide.change = undefined; },
  }));
  mockApi({
    "GET /api/guilds": [{ guildId: "222222222222222222", guildName: "Test Guild", iconUrl: null, isAdmin: true }],
    "GET /api/auth": { username: "sam", display_name: "Sam", avatar_url: null },
  });
});

const page = () => <DashboardLayout><h1>Page</h1><button type="button">Inside</button></DashboardLayout>;

describe("landmarks", () => {
  it("hold everything on the page, and the page links have a name", async () => {
    show(page());
    const links = await screen.findByRole("navigation", { name: "Test Guild pages" });
    expect(within(links).getAllByRole("link").map((l) => l.textContent)).toEqual(["Settings", "Schedules", "YouTube", "Suggestions", "Leaderboard"]);
    await expectNoAxeViolations({ wholePage: true });
  });

  it("the public leaderboard is in a main landmark", async () => {
    show(<PublicLeaderboardPage />);
    await screen.findByRole("button", { name: "Try again" });
    expect(screen.getByRole("main").contains(screen.getByRole("heading", { level: 1 }))).toBe(true);
    await expectNoAxeViolations({ wholePage: true });
  });

  it("the first stop skips to the page", async () => {
    const user = show(page());
    await user.tab();
    expect(focused().textContent).toBe("Skip to the page");
    await user.keyboard("{Enter}");
    expect(focused()).toBe(screen.getByRole("main"));
  });

  it("server initials aren't read beside the server's name", async () => {
    show(page());
    expect((await screen.findByText("TG")).getAttribute("aria-hidden")).toBe("true");
  });
});

describe("the verifications link", () => {
  const link = () => screen.queryByRole("link", { name: "Verifications" });

  it("is there only for the bot's owner", async () => {
    path.current = "/dashboard/profile";
    const user = { username: "sam", display_name: "Sam", avatar_url: null };
    mockApi({ "GET /api/guilds": [], "GET /api/auth": user });
    const { unmount } = render(page());
    await screen.findByText("Sam");
    expect(link()).toBeNull();
    unmount();

    mockApi({ "GET /api/guilds": [], "GET /api/auth": { ...user, is_bot_owner: true } });
    show(page());
    await screen.findByText("Sam");
    expect(link()!.getAttribute("href")).toBe("/dashboard/admin");
  });
});

describe("mobile menu", () => {
  it("exposes its state, and keeps the page behind it out of reach", async () => {
    const user = show(page());
    const main = screen.getByRole("main");
    expect(button("Open menu").getAttribute("aria-expanded")).toBe("false");
    await user.click(button("Open menu"));
    const menu = button("Close menu");
    expect(menu.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById(menu.getAttribute("aria-controls")!)).toBeTruthy();
    expect(main.hasAttribute("inert")).toBe(true);
    expect(document.body.style.overflow).toBe("hidden");
    // Without the style sheet, the wide window's rail and sidebar are there too
    await expectNoAxeViolations({ wholePage: true, except: ["landmark-unique"] });
    await user.click(menu);
    expect(main.hasAttribute("inert")).toBe(false);
    expect(document.body.style.overflow).toBe("");
  });

  it("closes on Escape from anywhere in it, and gives the focus back to its button", async () => {
    const user = show(page());
    await user.click(button("Open menu"));
    const drawer = document.getElementById(focused().getAttribute("aria-controls")!)!;
    (await within(drawer).findByRole("link", { name: "Schedules" })).focus();
    await user.keyboard("{Escape}");
    expect(focused()).toBe(button("Open menu"));
  });

  it("goes to the new page after a link in it", async () => {
    const { rerender } = render(page());
    const user = userEvent.setup();
    await user.click(button("Open menu"));
    const drawer = document.getElementById(focused().getAttribute("aria-controls")!)!;
    (await within(drawer).findByRole("link", { name: "Schedules" })).focus();
    path.current += "/schedules";
    rerender(page());
    await waitFor(() => expect(focused()).toBe(screen.getByRole("main")));
    expect(button("Open menu")).toBeTruthy();
  });

  it("closes when the window gets wide enough for the sidebar", async () => {
    const user = show(page());
    await user.click(button("Open menu"));
    act(() => wide.change!({ matches: true }));
    expect(screen.getByRole("main").hasAttribute("inert")).toBe(false);
  });
});
