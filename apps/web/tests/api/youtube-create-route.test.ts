import { beforeEach, describe, expect, it, vi } from "vitest";

// Adding a YouTube subscription, with the real query builder.

const state = vi.hoisted(() => ({ sql: [] as string[], rows: [] as unknown[][] }));
vi.mock("@/lib/auth", () => ({ getAuthenticatedUser: async () => "111111111111111111" }));
vi.mock("@/lib/discord", () => ({ checkGuildPermission: async () => true }));
const notifyBotReload = vi.hoisted(() => vi.fn());
vi.mock("@/lib/bot-webhook", () => ({ notifyBotReload }));
vi.mock("@/lib/db", async () => {
  const { drizzle } = await import("drizzle-orm/pg-proxy");
  return {
    db: drizzle(async (sql) => {
      state.sql.push(sql);
      // What Postgres does with a second row for the same channel
      if (state.rows.length === 0 && !sql.includes("on conflict")) {
        throw Object.assign(new Error('duplicate key value violates unique constraint "youtube_subs_guild_channel_unique"'), { code: "23505" });
      }
      return { rows: state.rows };
    }),
  };
});

import { POST } from "@/app/api/server/[guildId]/youtube/route";

const GUILD = "222222222222222222";
const CHANNEL = `UC${"a".repeat(22)}`;
const add = () =>
  POST(new Request("http://localhost/x", { method: "POST", body: JSON.stringify({ youtubeChannelId: CHANNEL, notifyChannelId: GUILD }) }), {
    params: Promise.resolve({ guildId: GUILD }),
  });

beforeEach(() => {
  state.sql = [];
  notifyBotReload.mockClear();
});

describe("POST /api/server/[guildId]/youtube", () => {
  it("answers 409 when the channel is already subscribed, and tells the bot nothing", async () => {
    state.rows = [];
    const res = await add();
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "This YouTube channel is already subscribed in this server" });
    expect(notifyBotReload).not.toHaveBeenCalled();
  });

  it("adds the channel, and tells the bot", async () => {
    state.rows = [["row-id", GUILD, CHANNEL, null, GUILD, null, null, true, "2026-01-01 00:00:00+00", "2026-01-01 00:00:00+00"]];
    const res = await add();
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ id: "row-id", youtubeChannelId: CHANNEL });
    expect(state.sql[0]).toContain('on conflict do nothing');
    expect(notifyBotReload).toHaveBeenCalledExactlyOnceWith(GUILD);
  });
});
