import cron, { type ScheduledTask } from "node-cron";
import { EmbedBuilder, type Client } from "discord.js";
import type { Logger } from "pino";
import type { LoggingService } from "../services/logging.service.js";
import { cronToHuman, type ScheduledMessageService } from "../services/scheduled-message.service.js";
import { toNodeCron } from "../utils/cron.js";
import { CHANNEL_GONE, postFailureReason } from "../utils/discord-errors.js";
import { fetchGuildTextChannel } from "../utils/guild-channel.js";
import { ROLE_AND_USER_MENTIONS } from "../utils/mentions.js";

interface ScheduledMessageRow {
  id: string;
  guildId: string;
  channelId: string;
  message: string;
  cronExpression: string;
  timezone: string;
  isEnabled: boolean;
  isEmbed: boolean;
  embedColor: string | null;
  embedTitle: string | null;
  updatedAt: Date;
}

/** What became of a test message. `reason` is written for the server's staff. */
export type JobTestResult = { status: "sent" } | { status: "failed"; reason: string } | { status: "not_found" };

interface TrackedJob {
  task: ScheduledTask;
  schedule: ScheduledMessageRow; // cached content — no DB read on each fire
}

export class SchedulerManager {
  private jobs = new Map<string, TrackedJob>();

  constructor(
    private client: Client,
    private service: ScheduledMessageService,
    private loggingService: LoggingService,
    private logger: Logger,
  ) {}

  /** Load all enabled schedules on startup. Sync is triggered externally (e.g., by XP flush). */
  async loadAll(): Promise<void> {
    await this.reload();
  }

  /** Full reload: sync in-memory jobs with the database. Called on startup and via /schedule reload */
  async reload(): Promise<void> {
    const dbSchedules = await this.service.getAllEnabled();
    const dbIds = new Set(dbSchedules.map((s) => s.id));

    // Remove jobs that no longer exist or are disabled
    for (const [id] of this.jobs) {
      if (!dbIds.has(id)) {
        this.removeJob(id);
      }
    }

    // Add or update jobs
    let added = 0;
    let updated = 0;
    for (const schedule of dbSchedules) {
      const existing = this.jobs.get(schedule.id);

      if (!existing) {
        this.addJob(schedule);
        added++;
      } else if (
        existing.schedule.cronExpression !== schedule.cronExpression ||
        existing.schedule.timezone !== schedule.timezone ||
        existing.schedule.updatedAt.getTime() !== schedule.updatedAt.getTime()
      ) {
        this.addJob(schedule);
        updated++;
      }
    }

    this.logger.info({ added, updated, total: this.jobs.size }, "Schedules synced");
  }

  /** Register a cron job for a scheduled message. A row that can't be scheduled is logged and skipped. */
  private addJob(schedule: ScheduledMessageRow): void {
    this.removeJob(schedule.id);
    try {
      this.startJob(schedule);
    } catch (err) {
      this.logger.error({ err, scheduleId: schedule.id, guildId: schedule.guildId }, "Could not schedule message");
    }
  }

  private startJob(schedule: ScheduledMessageRow): void {
    const expression = toNodeCron(schedule.cronExpression);
    if (!expression || !cron.validate(expression)) {
      this.logger.warn({ scheduleId: schedule.id, cron: schedule.cronExpression }, "Invalid cron expression");
      return;
    }

    const task = cron.schedule(expression, async () => {
      // Use cached schedule data — no DB read on each fire.
      // Cache is refreshed on reload(): startup, the 4-hour sync, the reload webhook and /admin reload.
      const cached = this.jobs.get(schedule.id);
      if (cached && cached.schedule.isEnabled) {
        await this.runJob(cached.schedule);
      }
    }, {
      timezone: schedule.timezone,
    });

    this.jobs.set(schedule.id, {
      task,
      schedule,
    });
  }

  /** Remove a cron job */
  private removeJob(scheduleId: string): void {
    const existing = this.jobs.get(scheduleId);
    if (existing) {
      void existing.task.stop();
      this.jobs.delete(scheduleId);
    }
  }

  /** Post a message whose time has come, and tell the server's log channel if that fails. */
  private async runJob(schedule: ScheduledMessageRow): Promise<void> {
    const reason = await this.executeJob(schedule);
    if (reason === null) return;
    const { id, guildId, channelId, cronExpression, timezone } = schedule;
    await this.loggingService.sendPostFailure(
      guildId,
      `schedule:${id}`,
      `The scheduled message for <#${channelId}> (${cronToHuman(cronExpression)}, ${timezone}) was not sent.`,
      reason,
      this.client,
      this.logger,
    );
  }

  /** Execute a scheduled message — send to the channel. Returns null once it is sent, or why it wasn't. Never throws. */
  private async executeJob(schedule: ScheduledMessageRow): Promise<string | null> {
    const log = this.logger.child({ scheduleId: schedule.id, guildId: schedule.guildId });

    try {
      const channel = await fetchGuildTextChannel(this.client, schedule.guildId, schedule.channelId, log);
      if (!channel) {
        log.warn("Channel not found or not text-based");
        return CHANNEL_GONE;
      }

      if (schedule.isEmbed) {
        const embed = new EmbedBuilder().setDescription(schedule.message);
        if (schedule.embedTitle) embed.setTitle(schedule.embedTitle);
        embed.setColor(schedule.embedColor ? parseInt(schedule.embedColor.replace("#", ""), 16) : 0x5865f2);
        await channel.send({ embeds: [embed] });
      } else {
        await channel.send({ content: schedule.message, allowedMentions: ROLE_AND_USER_MENTIONS });
      }

      // Fire-and-forget lastRun update — don't block message sending on DB write
      const now = new Date();
      this.service.updateLastRun(schedule.id, now).catch((err) => {
        log.warn({ err }, "Failed to update lastRun timestamp");
      });
      log.info("Scheduled message sent");
      return null;
    } catch (err) {
      log.error({ err }, "Failed to send scheduled message");
      return postFailureReason(err);
    }
  }

  /** Send a scheduled message immediately (for testing/preview) */
  async testJob(scheduleId: string, guildId: string): Promise<JobTestResult> {
    // Use cached data if available, fall back to DB for uncached/disabled jobs
    const cached = this.jobs.get(scheduleId);
    const schedule = cached?.schedule.guildId === guildId ? cached.schedule : await this.service.getById(scheduleId);
    if (!schedule || schedule.guildId !== guildId) return { status: "not_found" };
    const reason = await this.executeJob(schedule);
    return reason === null ? { status: "sent" } : { status: "failed", reason };
  }

  get activeJobCount(): number {
    return this.jobs.size;
  }
}
