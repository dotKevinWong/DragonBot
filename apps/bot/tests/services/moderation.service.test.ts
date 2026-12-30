import { describe, it, expect, vi } from "vitest";
import { DiscordAPIError, RESTJSONErrorCodes, type Client } from "discord.js";
import type { Logger } from "pino";
import { ModerationService, isBanSyncReason } from "../../src/services/moderation.service.js";
import type { GuildService } from "../../src/services/guild.service.js";

function apiError(code: number, message: string) {
  return new DiscordAPIError({ code, message }, code, 404, "GET", "/guilds/x", {});
}

/** Ban sync is on in "source", unless sourceSyncs is false, and in every server in `fetchResults`. */
function setup(fetchResults: Record<string, unknown>, sourceSyncs = true) {
  const syncing = new Set([...(sourceSyncs ? ["source"] : []), ...Object.keys(fetchResults)]);
  const guildService = {
    getAllBanSyncGuilds: vi.fn().mockResolvedValue([...syncing].map((guildId) => ({ guildId }))),
    disableBanSync: vi.fn().mockResolvedValue(null),
  };
  const ban = vi.fn().mockResolvedValue(undefined);
  const client = {
    guilds: {
      fetch: vi.fn(async (id: string) => {
        const result = fetchResults[id];
        if (result instanceof Error) throw result;
        return { members: { ban } };
      }),
    },
  } as unknown as Client;
  const logger = { info: vi.fn(), warn: vi.fn() } as unknown as Logger;
  const service = new ModerationService(guildService as unknown as GuildService);
  return { service, guildService, client, logger, ban };
}

describe("ModerationService.syncBan", () => {
  it("disables ban sync for a guild the bot is no longer in and keeps syncing the rest", async () => {
    const { service, guildService, client, logger, ban } = setup({
      gone: apiError(RESTJSONErrorCodes.UnknownGuild, "Unknown Guild"),
      ok: null,
    });

    const count = await service.syncBan("user-1", "source", client, logger);

    expect(count).toBe(1);
    expect(ban).toHaveBeenCalledTimes(1);
    expect(guildService.disableBanSync).toHaveBeenCalledWith("gone");
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("only warns on other errors without disabling ban sync", async () => {
    const { service, guildService, client, logger } = setup({
      forbidden: apiError(RESTJSONErrorCodes.MissingPermissions, "Missing Permissions"),
    });

    const count = await service.syncBan("user-1", "source", client, logger);

    expect(count).toBe(0);
    expect(guildService.disableBanSync).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it("doesn't disable ban sync for a non-Discord error that carries the Unknown Guild code", async () => {
    const plain = Object.assign(new Error("Unknown Guild"), { code: RESTJSONErrorCodes.UnknownGuild });
    const { service, guildService, client, logger } = setup({ odd: plain });

    const count = await service.syncBan("user-1", "source", client, logger);

    expect(count).toBe(0);
    expect(guildService.disableBanSync).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      { err: plain, userId: "user-1", guildId: "odd" },
      "Failed to sync ban to guild",
    );
  });

  it("skips the source guild", async () => {
    const { service, client, logger, ban } = setup({ source: null });

    const count = await service.syncBan("user-1", "source", client, logger);

    expect(count).toBe(0);
    expect(ban).not.toHaveBeenCalled();
  });

  it("copies nothing from a server that has ban sync off", async () => {
    const { service, client, logger, ban } = setup({ a: null, b: null }, false);

    expect(await service.syncBan("user-1", "source", client, logger)).toBe(0);
    expect(client.guilds.fetch).not.toHaveBeenCalled();
    expect(ban).not.toHaveBeenCalled();
  });

  it("gives each copied ban a reason that isBanSyncReason recognises", async () => {
    const { service, client, logger, ban } = setup({ a: null });

    await service.syncBan("user-1", "source", client, logger);

    expect(ban).toHaveBeenCalledWith("user-1", { reason: "Ban sync from guild source" });
    expect(isBanSyncReason("Ban sync from guild source")).toBe(true);
  });
});

describe("isBanSyncReason", () => {
  it("matches only a reason that starts with the ban sync text", () => {
    expect(isBanSyncReason("spam, see Ban sync from guild 1")).toBe(false);
    expect(isBanSyncReason("spam")).toBe(false);
    expect(isBanSyncReason(null)).toBe(false);
  });
});
