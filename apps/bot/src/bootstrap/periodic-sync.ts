import type { Logger } from "pino";
import type { GuildService } from "../services/guild.service.js";
import type { XpService } from "../services/xp.service.js";
import type { VerificationService } from "../services/verification.service.js";
import type { ReportService } from "../services/report.service.js";
import type { SchedulerManager } from "../lib/scheduler.js";
import type { BirthdayChecker } from "../lib/birthday-checker.js";
import type { YouTubeChecker } from "../lib/youtube-checker.js";
import type { CampusPoster } from "../lib/campus-poster.js";
import type { HoneypotWarningSync } from "../lib/honeypot-warning.js";

export const FOUR_HOURS_MS = 4 * 60 * 60 * 1000;

/** How long the sync waits for the XP flush before it goes on to the other steps. */
export const FLUSH_WAIT_MS = 2 * 60 * 1000;

export interface PeriodicSyncDeps {
  xpService: XpService;
  guildService: GuildService;
  scheduler: SchedulerManager;
  verificationService: VerificationService;
  reportService: ReportService;
  birthdayChecker: BirthdayChecker;
  youtubeChecker: YouTubeChecker;
  campusPoster: CampusPoster;
  honeypotWarning: HoneypotWarningSync;
  logger: Logger;
}

/**
 * Waits for the flush for FLUSH_WAIT_MS, then rejects. Only the waiting ends: the write is left to finish, and XpService
 * keeps later flushes behind it, so nothing is lost or added twice.
 */
async function flushOrStopWaiting(xpService: XpService, logger: Logger): Promise<void> {
  const flush = xpService.flush();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const waitedLongEnough = new Promise<"waited">((resolve) => {
    timer = setTimeout(() => resolve("waited"), FLUSH_WAIT_MS);
    timer.unref?.();
  });
  try {
    if ((await Promise.race([flush, waitedLongEnough])) !== "waited") return;
  } finally {
    clearTimeout(timer);
  }
  flush.catch((err) => logger.error({ err }, "XP flush failed after the sync stopped waiting for it"));
  throw new Error(`The XP flush hadn't finished after ${FLUSH_WAIT_MS / 1000} seconds`);
}

/** Starts the 4-hour combined sync timer: flush XP, reload schedules and delete expired verification codes and reports in one DB connection window. Unref'd. */
export function startPeriodicSync(deps: PeriodicSyncDeps): ReturnType<typeof setInterval> {
  const {
    xpService,
    guildService,
    scheduler,
    verificationService,
    reportService,
    birthdayChecker,
    youtubeChecker,
    campusPoster,
    honeypotWarning,
    logger,
  } = deps;
  // In this order: the honeypot sync lists servers from the settings cache, and the birthday check's writes drop entries
  // from it. Each step is caught on its own, so one failure doesn't skip the rest.
  const steps: [name: string, run: () => Promise<unknown>][] = [
    ["XP flush", () => flushOrStopWaiting(xpService, logger)],
    ["guild settings", () => guildService.hydrateAll()],
    ["schedule reload", () => scheduler.reload()],
    ["expired verification codes", () => verificationService.deleteExpired()],
    ["expired reports", () => reportService.deleteExpired()],
    ["birthday check", () => birthdayChecker.check()],
    ["YouTube check", () => youtubeChecker.check()],
    ["campus check", () => campusPoster.check()],
    ["honeypot warning sync", () => honeypotWarning.syncAll()],
  ];
  const syncTimer = setInterval(async () => {
    const failed: string[] = [];
    for (const [step, run] of steps) {
      try {
        await run();
      } catch (err) {
        failed.push(step);
        logger.error({ err, step }, "Periodic sync step failed");
      }
    }
    logger.info({ failed }, "Periodic sync finished");
  }, FOUR_HOURS_MS);
  if (syncTimer.unref) syncTimer.unref();
  return syncTimer;
}
