import { REPORT_RETENTION_DAYS } from "@dragonbot/db";
import type { ReportRepository, ReportRow } from "../repositories/report.repository.js";
import type { GuildService } from "./guild.service.js";
import { AppError, ErrorCode } from "../types/errors.js";
import { TTLCache } from "../utils/cache.js";
import { UsageLimiter } from "../utils/cooldown.js";
import type { ReportDraft } from "../utils/report-post.js";

const REPORTS_PER_HOUR = 5;
const HOUR_SECONDS = 60 * 60;
const DAY_MS = 24 * 60 * 60 * 1000;

/** How long a member has to send the modal, and how many opened reports are kept at once, one per member. */
const DRAFT_SECONDS = 15 * 60;
export const MAX_DRAFTS = 500;

/** Where a server's reports go, and the roles of ordinary members, who must not see that channel. */
export interface ReportTarget {
  reportsChannelId: string;
  verificationRoleId: string | null;
  introRoleId: string | null;
}

export class ReportService {
  /** Messages whose report is being written, as they were when the menu was opened. Only in memory. */
  private readonly drafts = new TTLCache<ReportDraft>(DRAFT_SECONDS, MAX_DRAFTS);
  private readonly limiter = new UsageLimiter(REPORTS_PER_HOUR, HOUR_SECONDS);

  constructor(
    private reportRepo: ReportRepository,
    private guildService: GuildService,
  ) {}

  /** Throws when the server takes no reports or the member can't send another one yet. */
  async checkCanReport(guildId: string, reporterId: string): Promise<void> {
    await this.targetOf(guildId);
    this.checkLimit(guildId, reporterId);
  }

  /** Keeps what the member is reporting until they send the modal. Replaces their earlier one in this server. */
  keepDraft(guildId: string, reporterId: string, draft: ReportDraft): void {
    this.drafts.set(`${guildId}:${reporterId}`, draft);
  }

  /** Gives out the member's draft for this message once. Null when it expired or they opened another one since. */
  takeDraft(guildId: string, reporterId: string, messageId: string): ReportDraft | null {
    const key = `${guildId}:${reporterId}`;
    const draft = this.drafts.get(key);
    if (draft?.messageId !== messageId) return null;
    this.drafts.invalidate(key);
    return draft;
  }

  /**
   * Stores the report, without any text, and counts it toward the member's limit. Returns its ID and the settings to post
   * it with. Call `withdraw` when it can't be posted.
   */
  async create(guildId: string, reporterId: string, draft: ReportDraft): Promise<ReportTarget & { id: string }> {
    const target = await this.targetOf(guildId);
    // No await between the check and the record
    this.checkLimit(guildId, reporterId);
    const key = `${guildId}:${reporterId}`;
    this.limiter.record(key);

    let id: string | null = null;
    try {
      id = await this.reportRepo.create({
        guildId,
        reporterId,
        reportedUserId: draft.authorId,
        channelId: draft.channelId,
        messageId: draft.messageId,
      });
    } finally {
      if (id === null) this.limiter.undo(key);
    }
    if (id === null) throw new AppError(ErrorCode.ALREADY_REPORTED, "You already reported this message.");
    return { id, ...target };
  }

  /** Undoes `create`, so that the member can report the message again. */
  async withdraw(guildId: string, reporterId: string, id: string): Promise<void> {
    this.limiter.undo(`${guildId}:${reporterId}`);
    await this.reportRepo.remove(id);
  }

  /**
   * Claims or closes a report for a member of staff. When someone else was first, `changed` is false and `report` is as
   * they left it. `report` is null when this server has no such report any more.
   */
  async handle(
    guildId: string,
    id: string,
    status: "claimed" | "closed",
    staffId: string,
  ): Promise<{ report: ReportRow | null; changed: boolean }> {
    const from = status === "claimed" ? (["open"] as const) : (["open", "claimed"] as const);
    const changed = await this.reportRepo.changeStatus(guildId, id, [...from], status, staffId);
    if (changed) return { report: changed, changed: true };
    return { report: await this.reportRepo.findInGuild(guildId, id), changed: false };
  }

  /** Deletes reports older than REPORT_RETENTION_DAYS. Returns how many. */
  async deleteExpired(): Promise<number> {
    return this.reportRepo.deleteBefore(new Date(Date.now() - REPORT_RETENTION_DAYS * DAY_MS));
  }

  private async targetOf(guildId: string): Promise<ReportTarget> {
    const settings = await this.guildService.getSettings(guildId);
    if (!settings?.isReportsEnabled || !settings.reportsChannelId) {
      throw new AppError(
        ErrorCode.REPORTS_DISABLED,
        "This server doesn't take reports here. Please contact its staff directly.",
      );
    }
    const { reportsChannelId, verificationRoleId, introRoleId } = settings;
    return { reportsChannelId, verificationRoleId, introRoleId };
  }

  private checkLimit(guildId: string, reporterId: string): void {
    const until = this.limiter.blockedUntil(`${guildId}:${reporterId}`);
    if (until === null) return;
    throw new AppError(
      ErrorCode.RATE_LIMITED,
      `You can send ${REPORTS_PER_HOUR} reports an hour. You can send the next one <t:${Math.ceil(until / 1000)}:R>. If it can't wait, contact the server's staff directly.`,
    );
  }
}
