import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { LeaderboardEntry } from "@/lib/leaderboard";
import { LeaderboardTable } from "@/components/leaderboard-table";

// The table both leaderboard pages show. Its HTML is a snapshot per fixture.

beforeEach(() => {
  // toLocaleString() follows the machine's language; the snapshots are in English
  vi.spyOn(Number.prototype, "toLocaleString").mockImplementation(function (this: number) {
    return new Intl.NumberFormat("en-US").format(this);
  });
  return () => { vi.restoreAllMocks(); };
});

function entry(i: number, overrides: Partial<LeaderboardEntry> = {}): LeaderboardEntry {
  return {
    discordId: `1000000000000000${i.toString().padStart(2, "0")}`,
    totalXp: 1234567 - i * 1000,
    level: 50 - i,
    messageCount: 98765 - i,
    xpMessageCount: 4321 - i,
    displayName: `User <${i}> & "co"`,
    avatarUrl: i % 2 === 0 ? `https://cdn.discordapp.com/avatars/${i}/a.png?x=1&y=2` : null,
    ...overrides,
  };
}

const FIXTURES: [string, LeaderboardEntry[]][] = [
  ["empty", []],
  ["one", [entry(0)]],
  ["five, mixed avatars, counts over 999", [0, 1, 2, 3, 4].map((i) => entry(i))],
  ["zeros and an empty avatar string", [entry(0, { totalXp: 0, level: 0, messageCount: 0, xpMessageCount: 0, avatarUrl: "" })]],
  ["twelve", Array.from({ length: 12 }, (_, i) => entry(i))],
];

const render = (entries: LeaderboardEntry[]) => renderToStaticMarkup(createElement(LeaderboardTable, { entries }));

describe("leaderboard table markup", () => {
  it.each(FIXTURES)("%s", (_name, entries) => {
    // One tag per line, so a change shows as a small diff
    expect(render(entries).replaceAll("><", ">\n<")).toMatchSnapshot();
  });

  it("pins the first rows (medals, avatar or placeholder, toLocaleString columns)", () => {
    const html = render([entry(0), entry(1), entry(2), entry(3)]);
    expect(html).toContain("🥇");
    expect(html).toContain("🥈");
    expect(html).toContain("🥉");
    expect(html).toContain('<span class="text-dc-text-muted">4</span>');
    expect(html).toContain('<img src="https://cdn.discordapp.com/avatars/0/a.png?x=1&amp;y=2" alt="" class="w-6 h-6 rounded-full shrink-0"/>');
    expect(html).toContain('<div class="w-6 h-6 rounded-full bg-dc-bg-tertiary shrink-0"></div>');
    expect(html).toContain("1,234,567");
    expect(html.match(/bg-dc-bg-tertiary\/30/g)).toHaveLength(3);
  });
});

describe("leaderboard paging", () => {
  it("numbers a later page from startRank, with no medals or highlight", () => {
    const html = renderToStaticMarkup(createElement(LeaderboardTable, { entries: [entry(0), entry(1)], startRank: 11 }));
    expect(html).toContain('<span class="text-dc-text-muted">11</span>');
    expect(html).toContain('<span class="text-dc-text-muted">12</span>');
    expect(html).not.toContain("🥇");
    expect(html).not.toContain("bg-dc-bg-tertiary/30");
  });

  it("asks for one row more than a page and splits it off", async () => {
    const { leaderboardPageQuery, splitLeaderboardPage, LEADERBOARD_PAGE_SIZE } = await import("@/components/leaderboard-pager");
    expect(LEADERBOARD_PAGE_SIZE).toBe(10);
    expect(leaderboardPageQuery(0)).toBe("offset=0&limit=11");
    expect(leaderboardPageQuery(2)).toBe("offset=20&limit=11");
    expect(splitLeaderboardPage(Array.from({ length: 11 }, (_, i) => i))).toEqual({ rows: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], hasMore: true });
    expect(splitLeaderboardPage([1, 2])).toEqual({ rows: [1, 2], hasMore: false });
  });
});
