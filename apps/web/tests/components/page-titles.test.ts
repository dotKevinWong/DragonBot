import { existsSync, readdirSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { Metadata } from "next";
import { describe, expect, it, vi } from "vitest";

// Each page has its own title: its own metadata, or that of the layout beside it.

vi.mock("next/navigation", () => ({ redirect: () => {} }));

const APP = fileURLToPath(new URL("../../src/app/", import.meta.url));
const REDIRECTS = ["dashboard/page.tsx"];
const pages = readdirSync(APP, { recursive: true, encoding: "utf8" }).filter((f) => /(^|\/)(page|not-found)\.tsx$/.test(f) && !REDIRECTS.includes(f));

async function titleOf(page: string): Promise<unknown> {
  const own = ((await import(APP + page)) as { metadata?: Metadata }).metadata?.title;
  if (own) return own;
  const layout = `${dirname(APP + page)}/layout.tsx`;
  return existsSync(layout) ? ((await import(layout)) as { metadata?: Metadata }).metadata?.title : undefined;
}

describe("page titles", () => {
  it("are set, name DragonBot, and are all different", async () => {
    expect(pages.length).toBeGreaterThanOrEqual(9);
    const titles = await Promise.all(pages.map(titleOf));
    for (const [i, title] of titles.entries()) expect(title, pages[i]).toEqual(expect.stringContaining("DragonBot"));
    expect(new Set(titles).size).toBe(pages.length);
  });
});
