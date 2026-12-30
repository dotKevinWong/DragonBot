import { afterEach, describe, it, expect, vi } from "vitest";
import { DiscordAPIError, type Client } from "discord.js";
import type { Logger } from "pino";
import { SchedulerManager } from "../../src/lib/scheduler.js";
import type { LoggingService } from "../../src/services/logging.service.js";
import type { ScheduledMessageService } from "../../src/services/scheduled-message.service.js";

const discordError = (code: number, message: string) => new DiscordAPIError({ code, message }, code, 403, "POST", "https://discord.example", {});

/** Server g1's schedule s1 posts to channel c1, which Discord resolves to a text channel in `channelGuildId`. */
function setup(channelGuildId: string) {
  const schedule = {
    id: "s1",
    guildId: "g1",
    channelId: "c1",
    message: "Office hours start now",
    cronExpression: "0 9 * * *",
    timezone: "UTC",
    isEnabled: true,
    isEmbed: false,
    embedColor: null,
    embedTitle: null,
    updatedAt: new Date(),
  };
  const service = {
    getAllEnabled: vi.fn(async () => [schedule]),
    getById: vi.fn(async (_id: string) => schedule),
    updateLastRun: vi.fn(async () => undefined),
  };
  const send = vi.fn(async (_content: unknown) => ({}));
  const fetch = vi.fn(async (_channelId: string) => ({
    id: "c1",
    guildId: channelGuildId,
    isDMBased: () => false,
    isTextBased: () => true,
    send,
  }));
  const client = { channels: { fetch } } as unknown as Client;
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const logger = { ...log, child: vi.fn(() => log) } as unknown as Logger;
  const logging = { sendPostFailure: vi.fn(async (..._args: unknown[]) => undefined) };
  const scheduler = new SchedulerManager(client, service as unknown as ScheduledMessageService, logging as unknown as LoggingService, logger);
  return { scheduler, service, client, logger, logging, send, fetch, log };
}

describe("SchedulerManager.testJob", () => {
  it("never sends a scheduled message to a channel in another server", async () => {
    const { scheduler, send, log } = setup("g2");

    await scheduler.testJob("s1", "g1");

    expect(send).not.toHaveBeenCalled();
    expect(log.warn).toHaveBeenCalledWith(
      expect.objectContaining({ guildId: "g1", channelId: "c1", channelGuildId: "g2" }),
      expect.any(String),
    );
  });

  it("sends a scheduled message to a channel in the same server, and lets the roles and users it mentions ping", async () => {
    const { scheduler, send, fetch, log } = setup("g1");

    await scheduler.testJob("s1", "g1");

    expect(fetch).toHaveBeenCalledWith("c1");
    expect(send).toHaveBeenCalledWith({ content: "Office hours start now", allowedMentions: { parse: ["roles", "users"] } });
    expect(log.error).not.toHaveBeenCalled();
  });

  it("says what became of the message", async () => {
    const sent = setup("g1");
    expect(await sent.scheduler.testJob("s1", "g1")).toEqual({ status: "sent" });

    const elsewhere = setup("g2");
    expect(await elsewhere.scheduler.testJob("s1", "g1")).toEqual({
      status: "failed",
      reason: "The channel doesn't exist any more, or isn't a text channel of this server.",
    });

    const refused = setup("g1");
    refused.send.mockRejectedValue(discordError(50013, "Missing Permissions"));
    expect(await refused.scheduler.testJob("s1", "g1")).toEqual({ status: "failed", reason: expect.stringContaining("isn't allowed to post") });
    expect(refused.log.error).toHaveBeenCalledWith({ err: expect.any(Error) }, "Failed to send scheduled message");

    expect(await sent.scheduler.testJob("s1", "g9")).toEqual({ status: "not_found" });
  });
});

describe("a scheduled message that isn't sent", () => {
  afterEach(() => void vi.useRealTimers());

  it("is reported to the server's log channel when its time came, but not after a test", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-01-04T08:59:59Z"));
    const { scheduler, send, client, logger, logging } = setup("g1");
    await scheduler.loadAll();
    send.mockRejectedValue(discordError(50013, "Missing Permissions"));

    await scheduler.testJob("s1", "g1");
    expect(logging.sendPostFailure).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(2_000);
    expect(logging.sendPostFailure).toHaveBeenCalledTimes(1);
    expect(logging.sendPostFailure).toHaveBeenCalledWith(
      "g1", "schedule:s1", "The scheduled message for <#c1> (Daily at 9AM, UTC) was not sent.", expect.stringContaining("isn't allowed to post"), client, logger,
    );
  });
});
