import type { Client } from "discord.js";
import type { Logger } from "pino";
import { SchedulerManager } from "../lib/scheduler.js";
import { BirthdayChecker } from "../lib/birthday-checker.js";
import { YouTubeChecker } from "../lib/youtube-checker.js";
import { CampusPoster } from "../lib/campus-poster.js";
import { HoneypotWarningSync } from "../lib/honeypot-warning.js";
import { SuggestionUpdates } from "../lib/suggestion-updates.js";
import { startWebhookServer } from "../lib/webhook-server.js";
import type { YouTubeRepository } from "../repositories/youtube.repository.js";
import type { ScheduledMessageService } from "../services/scheduled-message.service.js";
import type { BirthdayService } from "../services/birthday.service.js";
import type { YouTubeService } from "../services/youtube.service.js";
import type { AcademicCalendarService } from "../services/academic-calendar.service.js";
import type { CampusEventsService } from "../services/campus-events.service.js";
import type { GuildService } from "../services/guild.service.js";
import type { HoneypotService } from "../services/honeypot.service.js";
import type { LoggingService } from "../services/logging.service.js";
import type { SuggestionService } from "../services/suggestion.service.js";
import type { BotContext } from "../types/context.js";
import { isConnected } from "../utils/connection.js";
import { startPeriodicSync } from "./periodic-sync.js";

export interface StartupDeps {
  /** The client the workers are built with (the ready event's client is used only for the "Bot is online" log). */
  client: Client;
  ctx: BotContext;
  youtubeRepo: YouTubeRepository;
}

/** Constructors and starters runStartup uses, injectable so tests can record the order. */
export interface StartupFactories {
  createScheduler(
    client: Client,
    scheduledMessageService: ScheduledMessageService,
    loggingService: LoggingService,
    logger: Logger,
  ): SchedulerManager;
  createBirthdayChecker(
    client: Client,
    birthdayService: BirthdayService,
    guildService: GuildService,
    loggingService: LoggingService,
    logger: Logger,
  ): BirthdayChecker;
  createYouTubeChecker(
    client: Client,
    youtubeService: YouTubeService,
    youtubeRepo: YouTubeRepository,
    loggingService: LoggingService,
    logger: Logger,
  ): YouTubeChecker;
  createCampusPoster(
    client: Client,
    guildService: GuildService,
    academicCalendar: AcademicCalendarService,
    campusEvents: CampusEventsService,
    loggingService: LoggingService,
    logger: Logger,
  ): CampusPoster;
  createHoneypotWarning(
    client: Client,
    guildService: GuildService,
    honeypotService: HoneypotService,
    loggingService: LoggingService,
    logger: Logger,
  ): HoneypotWarningSync;
  createSuggestionUpdates(
    client: Client,
    suggestionService: SuggestionService,
    guildService: GuildService,
    logger: Logger,
  ): SuggestionUpdates;
  startWebhookServer: typeof startWebhookServer;
  startPeriodicSync: typeof startPeriodicSync;
}

export const defaultStartupFactories: StartupFactories = {
  createScheduler: (client, scheduledMessageService, loggingService, logger) =>
    new SchedulerManager(client, scheduledMessageService, loggingService, logger),
  createBirthdayChecker: (client, birthdayService, guildService, loggingService, logger) =>
    new BirthdayChecker(client, birthdayService, guildService, loggingService, logger),
  createYouTubeChecker: (client, youtubeService, youtubeRepo, loggingService, logger) =>
    new YouTubeChecker(client, youtubeService, youtubeRepo, loggingService, logger),
  createCampusPoster: (client, guildService, academicCalendar, campusEvents, loggingService, logger) =>
    new CampusPoster(client, guildService, academicCalendar, campusEvents, loggingService, logger),
  createHoneypotWarning: (client, guildService, honeypotService, loggingService, logger) =>
    new HoneypotWarningSync(client, guildService, honeypotService, loggingService, logger),
  createSuggestionUpdates: (client, suggestionService, guildService, logger) =>
    new SuggestionUpdates(client, suggestionService, guildService, logger),
  startWebhookServer,
  startPeriodicSync,
};

/** Longer than the host gives an old process to stop (`drainingSeconds` in railway.json), so its XP is saved by then. */
export const XP_REFRESH_DELAY_MS = 60_000;

/**
 * The clientReady startup sequence. The order is load-bearing (see docs/architecture.md "Startup Sequence"): hydrate settings,
 * hydrate XP, load schedules, build the workers, start the webhook server and the 4-hour timer, then run the slow
 * birthday, YouTube and campus checks, and the honeypot warning sync last. A rejection from any step except the schedule load,
 * the campus dates and the final sync propagates to the caller (in production, the unhandledRejection handler).
 */
export async function runStartup(
  readyClient: Client<true>,
  deps: StartupDeps,
  factories: StartupFactories = defaultStartupFactories,
): Promise<void> {
  const { client, ctx, youtubeRepo } = deps;
  const { logger, config } = ctx;
  const {
    guild: guildService,
    xp: xpService,
    scheduledMessage: scheduledMessageService,
    birthday: birthdayService,
    youtube: youtubeService,
    honeypot: honeypotService,
    suggestion: suggestionService,
    logging: loggingService,
    verification: verificationService,
    report: reportService,
    academicCalendar: academicCalendarService,
    campusEvents: campusEventsService,
  } = ctx.services;

  logger.info({ user: readyClient.user.tag, guilds: readyClient.guilds.cache.size }, "Bot is online");

  // Hydrate guild settings into memory (eliminates DB reads during normal operation)
  const guildCount = await guildService.hydrateAll();
  logger.info({ guildCount }, "Guild settings hydrated");

  // Hydrate XP data into memory
  await xpService.hydrate();
  // Then once more for what the process this one replaces saves while it stops
  setTimeout(() => {
    xpService.refresh().catch((err) => logger.error({ err }, "XP refresh after startup failed"));
  }, XP_REFRESH_DELAY_MS).unref();

  // Start scheduled message cron jobs
  const scheduler = factories.createScheduler(client, scheduledMessageService, loggingService, logger);
  try {
    await scheduler.loadAll();
  } catch (err) {
    // The 4-hour timer, a dashboard save and /admin reload all try again
    logger.error({ err }, "Loading schedules failed");
  }
  ctx.scheduler = scheduler;

  // Academic dates for /deadlines. The campus check at the end tries again
  try {
    await academicCalendarService.load();
  } catch (err) {
    logger.error({ err }, "Loading the academic dates failed");
  }

  // Birthday checker — runs on startup (catch-up, below) and via 4-hour sync timer
  const birthdayChecker = factories.createBirthdayChecker(client, birthdayService, guildService, loggingService, logger);

  // YouTube checker — runs on startup (below) and via 4-hour sync timer. Each run announces every
  // video newer than the last one seen, so restarts and the long interval don't drop uploads.
  const youtubeChecker = factories.createYouTubeChecker(client, youtubeService, youtubeRepo, loggingService, logger);

  // Academic deadlines and campus events — runs on startup (below) and via 4-hour sync timer
  const campusPoster = factories.createCampusPoster(
    client,
    guildService,
    academicCalendarService,
    campusEventsService,
    loggingService,
    logger,
  );

  // Honeypot warning sync — runs on startup (below), via the 4-hour sync timer, after dashboard saves, on /admin reload
  // and when the warning is deleted
  const honeypotWarning = factories.createHoneypotWarning(
    client,
    guildService,
    honeypotService,
    loggingService,
    logger,
  );
  ctx.honeypotWarning = honeypotWarning;

  // Start webhook server for instant cache invalidation from web dashboard. Before the slow startup checks below,
  // so dashboard reload pings sent during them are not refused.
  if (config.BOT_WEBHOOK_SECRET) {
    const suggestionUpdates = factories.createSuggestionUpdates(client, suggestionService, guildService, logger);
    factories.startWebhookServer({
      port: config.BOT_WEBHOOK_PORT,
      secret: config.BOT_WEBHOOK_SECRET,
      guildService,
      logger,
      getScheduler: () => ctx.scheduler,
      isReady: () => isConnected(client),
      // A dashboard save for one server resets that server's repost budget, so an admin can retry its warning.
      onGuildReload: (guildId) =>
        guildId ? honeypotWarning.sync(guildId, { resetBudget: true }) : honeypotWarning.syncAll(),
      onSuggestionStatus: (guildId, suggestionId) => suggestionUpdates.handle(guildId, suggestionId),
    });
  }

  // Start 4-hour combined sync timer
  factories.startPeriodicSync({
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
  });

  // Startup birthday catch-up and YouTube check. After the webhook server and the timer, which they can take minutes
  // to finish.
  await birthdayChecker.check();
  logger.info("Birthday checker initialized");

  await youtubeChecker.check();
  logger.info("YouTube checker initialized");

  await campusPoster.check();

  // Last, so a slow sync can't hold back the webhook server or the timer. Caught here too, so it can't crash the bot.
  try {
    await honeypotWarning.syncAll();
  } catch (err) {
    logger.error({ err }, "Startup honeypot warning sync failed");
  }
}
