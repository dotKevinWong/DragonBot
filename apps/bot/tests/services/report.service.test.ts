import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReportRepository } from "../../src/repositories/report.repository.js";
import type { GuildService } from "../../src/services/guild.service.js";
import { MAX_DRAFTS, ReportService } from "../../src/services/report.service.js";
import type { ReportDraft } from "../../src/utils/report-post.js";

const draft = (messageId: string): ReportDraft => ({
  messageId, channelId: "c1", authorId: "a1", authorName: "someone", isWebhook: false, text: "hello", attachments: "", sentAt: 0,
});

function setup() {
  const repo = { create: vi.fn(async () => "r1" as string | null), deleteBefore: vi.fn(async (_time: Date) => 2) };
  const guildService = { getSettings: async () => ({ isReportsEnabled: true, reportsChannelId: "c9" }) };
  return { repo, service: new ReportService(repo as unknown as ReportRepository, guildService as unknown as GuildService) };
}

afterEach(() => void vi.useRealTimers());

describe("ReportService", () => {
  it("keeps one draft per member and server, and gives it out once", () => {
    const { service } = setup();
    service.keepDraft("g1", "u1", draft("m1"));
    service.keepDraft("g2", "u1", draft("m2"));
    service.keepDraft("g1", "u1", draft("m3"));
    expect(service.takeDraft("g1", "u1", "m1")).toBeNull();
    expect(service.takeDraft("g1", "u1", "m3")).toEqual(draft("m3"));
    expect(service.takeDraft("g1", "u1", "m3")).toBeNull();
    expect(service.takeDraft("g2", "u1", "m2")).toEqual(draft("m2"));
  });

  it("holds a limited number of drafts", () => {
    const { service } = setup();
    for (let i = 0; i <= MAX_DRAFTS; i++) service.keepDraft("g1", `u${i}`, draft("m1"));
    expect(service.takeDraft("g1", "u0", "m1")).toBeNull();
    expect(service.takeDraft("g1", "u1", "m1")).not.toBeNull();
    expect(service.takeDraft("g1", `u${MAX_DRAFTS}`, "m1")).not.toBeNull();
  });

  it("doesn't let reports sent at the same time pass the limit", async () => {
    const { service, repo } = setup();
    const sent = await Promise.allSettled(Array.from({ length: 7 }, (_, i) => service.create("g1", "u1", draft(`m${i}`))));
    expect(sent.filter((s) => s.status === "fulfilled")).toHaveLength(5);
    expect(repo.create).toHaveBeenCalledTimes(5);
    expect(sent[6]).toMatchObject({ reason: { code: "RATE_LIMITED" } });
  });

  it("deletes reports older than 90 days", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-30T12:00:00Z"));
    const { service, repo } = setup();
    expect(await service.deleteExpired()).toBe(2);
    expect(repo.deleteBefore).toHaveBeenCalledWith(new Date("2026-10-01T12:00:00Z"));
  });
});
