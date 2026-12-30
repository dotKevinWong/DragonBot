import { afterEach, describe, expect, it, vi } from "vitest";
import { Collection, type Guild } from "discord.js";
import { getAllMembers } from "../../src/utils/guild-members.js";

/** A server of `memberCount` with `cached` members in the cache. Its fetch fills the cache with `fetched` members. */
function setup(memberCount: number, cached: number, fetched = memberCount) {
  const cache = new Collection<string, { id: string }>();
  const fill = (n: number) => {
    for (let i = 0; i < n; i++) cache.set(`u${i}`, { id: `u${i}` });
  };
  fill(cached);
  const fetch = vi.fn(async () => {
    await new Promise((r) => setImmediate(r));
    fill(fetched);
    return cache;
  });
  return { guild: { memberCount, members: { cache, fetch } } as unknown as Guild, fetch, cache };
}

afterEach(() => void vi.useRealTimers());

describe("getAllMembers", () => {
  it("makes no request when every member is cached", async () => {
    const { guild, fetch } = setup(3, 3);
    expect((await getAllMembers(guild)).size).toBe(3);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("requests the members once for callers at the same time, and not again after that", async () => {
    const { guild, fetch } = setup(3, 1);
    const results = await Promise.all([getAllMembers(guild), getAllMembers(guild)]);
    expect(results.map((r) => r.size)).toEqual([3, 3]);
    expect((await getAllMembers(guild)).size).toBe(3);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("doesn't ask again within a minute when Discord counts more members than it returned", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { guild, fetch } = setup(5, 0, 4);
    await getAllMembers(guild);
    vi.setSystemTime(Date.now() + 59_000);
    expect((await getAllMembers(guild)).size).toBe(4);
    expect(fetch).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 2_000);
    await getAllMembers(guild);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("passes a failed request on, and asks again the next time", async () => {
    const { guild, fetch } = setup(3, 1);
    fetch.mockRejectedValueOnce(new Error("rate limited"));
    await expect(getAllMembers(guild)).rejects.toThrow("rate limited");
    expect((await getAllMembers(guild)).size).toBe(3);
  });
});
