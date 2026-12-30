import { describe, it, expect, vi } from "vitest";
import type { Client } from "discord.js";
import type { Logger } from "pino";
import { YouTubeChecker } from "../../src/lib/youtube-checker.js";
import type { LoggingService } from "../../src/services/logging.service.js";
import { YouTubeService, type YouTubeVideo } from "../../src/services/youtube.service.js";
import type { YouTubeRepository, YouTubeSubscriptionRow } from "../../src/repositories/youtube.repository.js";

function video(id: string, hoursAgo: number): YouTubeVideo {
  return {
    id,
    title: `Video ${id}`,
    url: `https://www.youtube.com/watch?v=${id}`,
    author: "Drexel University",
    publishedAt: new Date(Date.now() - hoursAgo * 3600_000).toISOString(),
    thumbnailUrl: "",
  };
}

function setup(lastVideoId: string | null, videos: YouTubeVideo[]) {
  const sub: YouTubeSubscriptionRow = {
    id: "sub-1",
    guildId: "guild-1",
    youtubeChannelId: "UCWmrDUqDzI0PjXr2xYWpjYQ",
    youtubeChannelName: "Drexel University",
    notifyChannelId: "chan-1",
    customMessage: null,
    lastVideoId,
    isEnabled: true,
  };
  const repo = {
    getEnabledSubscriptions: vi.fn().mockResolvedValue([sub]),
    updateLastVideoId: vi.fn().mockResolvedValue(undefined),
  };
  const service = new YouTubeService();
  vi.spyOn(service, "fetchRecentVideos").mockResolvedValue(videos);
  const send = vi.fn().mockResolvedValue(undefined);
  const client = {
    channels: {
      fetch: vi.fn().mockResolvedValue({ id: "chan-1", guildId: "guild-1", isDMBased: () => false, isTextBased: () => true, send }),
    },
  } as unknown as Client;
  const child = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
  const logger = { child: () => child } as unknown as Logger;
  const logging = { sendPostFailure: vi.fn(async () => undefined) };
  const checker = new YouTubeChecker(
    client,
    service,
    repo as unknown as YouTubeRepository,
    logging as unknown as LoggingService,
    logger,
  );
  return { checker, repo, send, logging, client, child };
}

describe("YouTubeChecker", () => {
  it("announces every video uploaded since the last seen one, oldest first", async () => {
    const { checker, repo, send } = setup("old", [video("c", 1), video("b", 2), video("old", 30)]);
    await checker.check();
    expect(repo.updateLastVideoId).toHaveBeenCalledWith("sub-1", "c");
    expect(send.mock.calls.map((c) => c[0].content)).toEqual([
      expect.stringContaining("watch?v=b"),
      expect.stringContaining("watch?v=c"),
    ]);
  });

  it("announces new videos on the startup check too", async () => {
    const { checker, send } = setup("old", [video("new", 1), video("old", 30)]);
    await checker.check();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("records a baseline without announcing on the first check", async () => {
    const { checker, repo, send } = setup(null, [video("a", 1)]);
    await checker.check();
    expect(repo.updateLastVideoId).toHaveBeenCalledWith("sub-1", "a");
    expect(send).not.toHaveBeenCalled();
  });

  it("re-baselines without announcing when the last seen video left the feed", async () => {
    const { checker, repo, send } = setup("deleted", [video("b", 1), video("a", 2)]);
    await checker.check();
    expect(repo.updateLastVideoId).toHaveBeenCalledWith("sub-1", "b");
    expect(send).not.toHaveBeenCalled();
  });

  it("does not announce stale videos after a long outage", async () => {
    const { checker, send } = setup("old", [video("fresh", 1), video("stale", 24 * 10), video("old", 24 * 11)]);
    await checker.check();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0].content).toContain("watch?v=fresh");
  });

  it("does nothing when the latest video is already seen", async () => {
    const { checker, repo, send } = setup("a", [video("a", 1)]);
    await checker.check();
    expect(repo.updateLastVideoId).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
});

describe("YouTubeChecker, when a post fails", () => {
  const notice = (reason: string) => ["guild-1", "youtube:sub-1", "A new video of **Drexel University** was not announced in <#chan-1>.", reason, expect.anything(), expect.anything()];

  it("still announces the subscription's other videos, and tells the server's log channel", async () => {
    const { checker, send, logging, child } = setup("old", [video("c", 1), video("b", 2), video("old", 30)]);
    send.mockRejectedValueOnce(new Error("socket hang up"));
    await checker.check();
    expect(send).toHaveBeenCalledTimes(2);
    expect(child.error).toHaveBeenCalledTimes(1);
    expect(logging.sendPostFailure.mock.calls).toEqual([notice("Discord couldn't be reached, or refused the message.")]);
  });

  it("tells the log channel when the channel is gone", async () => {
    const { checker, send, logging, client } = setup("old", [video("c", 1), video("old", 30)]);
    vi.mocked(client.channels.fetch).mockResolvedValue(null);
    await checker.check();
    expect(send).not.toHaveBeenCalled();
    expect(logging.sendPostFailure.mock.calls).toEqual([notice("The channel doesn't exist any more, or isn't a text channel of this server.")]);
  });
});

const announcedVideo: YouTubeVideo = {
  id: "v1",
  title: "Week 1 recap",
  url: "https://www.youtube.com/watch?v=v1",
  author: "Drexel CCI",
  publishedAt: "2026-10-30T12:00:00Z",
  thumbnailUrl: "https://i.ytimg.com/vi/v1/hqdefault.jpg",
};

/** Server g1's notify channel c1 resolves to a text channel in `channelGuildId`. */
function setupAnnounce(channelGuildId: string) {
  const send = vi.fn(async (_content: unknown) => ({}));
  const fetch = vi.fn(async (_channelId: string) => ({
    id: "c1",
    guildId: channelGuildId,
    isDMBased: () => false,
    isTextBased: () => true,
    send,
  }));
  const client = { channels: { fetch } } as unknown as Client;
  const youtubeService = { buildNotificationMessage: vi.fn(() => "New video: Week 1 recap") };
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
  const logger = { ...log, child: vi.fn(() => log) } as unknown as Logger;
  const checker = new YouTubeChecker(
    client,
    youtubeService as unknown as YouTubeService,
    {} as YouTubeRepository,
    {} as LoggingService,
    logger,
  );
  return { checker, send, log, logger };
}

describe("YouTubeChecker.announce", () => {
  it("never announces in a notify channel in another server", async () => {
    const { checker, send, log, logger } = setupAnnounce("g2");

    await checker["announce"]("g1", "c1", announcedVideo, null, logger);

    expect(send).not.toHaveBeenCalled();
    expect(log.warn).toHaveBeenCalledWith(
      expect.objectContaining({ guildId: "g1", channelId: "c1", channelGuildId: "g2" }),
      expect.any(String),
    );
  });

  it("announces in a notify channel in the same server", async () => {
    const { checker, send, logger } = setupAnnounce("g1");

    await checker["announce"]("g1", "c1", announcedVideo, null, logger);

    expect(send).toHaveBeenCalledWith({ content: "New video: Week 1 recap", allowedMentions: { parse: [], roles: [], users: [] } });
  });

  it("lets only the roles and users in the server's own template ping", async () => {
    const { checker, send, logger } = setupAnnounce("g1");

    await checker["announce"]("g1", "c1", announcedVideo, "@here <@&55> {title}", logger);

    expect(send).toHaveBeenCalledWith(expect.objectContaining({ allowedMentions: { parse: [], roles: ["55"], users: [] } }));
  });
});
