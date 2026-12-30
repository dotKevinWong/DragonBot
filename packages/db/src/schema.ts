import {
  pgTable,
  varchar,
  boolean,
  text,
  timestamp,
  integer,
  unique,
  uuid,
  index,
  jsonb,
} from "drizzle-orm/pg-core";
import { DEADLINE_CATEGORIES, REPORT_STATUSES } from "./contracts";
import { HONEYPOT_ACTIONS, REPEAT_SPAM_DEFAULT_CHANNELS, REPEAT_SPAM_MATCH_MODES } from "./honeypot";

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  discordId: varchar("discord_id", { length: 20 }).notNull().unique(),
  email: text("email"),
  isVerified: boolean("is_verified").notNull().default(false),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  isBanned: boolean("is_banned").notNull().default(false),
  banGuildId: varchar("ban_guild_id", { length: 20 }),
  bannedAt: timestamp("banned_at", { withTimezone: true }),
  isProfileDisabled: boolean("is_profile_disabled").notNull().default(false),
  jwtInvalidBefore: timestamp("jwt_invalid_before", { withTimezone: true }),
  name: text("name"),
  pronouns: text("pronouns"),
  major: text("major"),
  college: text("college"),
  year: text("year"),
  plan: text("plan"),
  description: text("description"),
  coop1: text("coop1"),
  coop2: text("coop2"),
  coop3: text("coop3"),
  clubs: text("clubs").array(),

  // Birthday
  birthMonth: integer("birth_month"),
  birthDay: integer("birth_day"),
  birthYear: integer("birth_year"),

  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const guilds = pgTable("guilds", {
  id: uuid("id").primaryKey().defaultRandom(),
  guildId: varchar("guild_id", { length: 20 }).notNull().unique(),
  guildName: text("guild_name"),

  // Verification
  verificationRoleId: varchar("verification_role_id", { length: 20 }),
  isVerificationSyncEnabled: boolean("is_verification_sync_enabled").notNull().default(true),

  // Ban Sync
  isBanSyncEnabled: boolean("is_ban_sync_enabled").notNull().default(false),

  // Welcome
  welcomeChannelId: varchar("welcome_channel_id", { length: 20 }),
  welcomeMessage: text("welcome_message"),
  isWelcomeEnabled: boolean("is_welcome_enabled").notNull().default(false),
  dmWelcomeMessage: text("dm_welcome_message"),
  isDmWelcomeEnabled: boolean("is_dm_welcome_enabled").notNull().default(false),

  // Logging
  logChannelId: varchar("log_channel_id", { length: 20 }),
  isLoggingEnabled: boolean("is_logging_enabled").notNull().default(false),
  logEvents: text("log_events").array().notNull().default([]),

  // Introduction Gate
  introChannelId: varchar("intro_channel_id", { length: 20 }),
  introRoleId: varchar("intro_role_id", { length: 20 }),
  isIntroGateEnabled: boolean("is_intro_gate_enabled").notNull().default(false),
  introMinChars: integer("intro_min_chars").notNull().default(24),
  introMinWords: integer("intro_min_words").notNull().default(5),
  introMinSubstantiveWords: integer("intro_min_substantive_words").notNull().default(3),
  introUniqueWordRatio: integer("intro_unique_word_ratio").notNull().default(50),
  introMaxRepeatedCharPct: integer("intro_max_repeated_char_pct").notNull().default(50),

  // Mod Notes
  modNotesChannelId: varchar("mod_notes_channel_id", { length: 20 }),

  // Reports to moderators
  isReportsEnabled: boolean("is_reports_enabled").notNull().default(false),
  reportsChannelId: varchar("reports_channel_id", { length: 20 }),

  // Honeypot
  isHoneypotEnabled: boolean("is_honeypot_enabled").notNull().default(false),
  honeypotChannelId: varchar("honeypot_channel_id", { length: 20 }),
  honeypotAction: text("honeypot_action", { enum: HONEYPOT_ACTIONS }).notNull().default("kick"),
  honeypotWarningChannelId: varchar("honeypot_warning_channel_id", { length: 20 }), // bot-managed
  honeypotWarningMessageId: varchar("honeypot_warning_message_id", { length: 20 }), // bot-managed
  isRepeatSpamEnabled: boolean("is_repeat_spam_enabled").notNull().default(false),
  repeatSpamChannelCount: integer("repeat_spam_channel_count").notNull().default(REPEAT_SPAM_DEFAULT_CHANNELS),
  repeatSpamMatchMode: text("repeat_spam_match_mode", { enum: REPEAT_SPAM_MATCH_MODES }).notNull().default("ignore_case"),

  // Suggestions
  isSuggestionsEnabled: boolean("is_suggestions_enabled").notNull().default(true),

  // AI / Ask
  isAskEnabled: boolean("is_ask_enabled").notNull().default(true),
  askSystemPrompt: text("ask_system_prompt"),

  // Off-Topic
  offtopicImages: text("offtopic_images").array().notNull().default([]),
  offtopicMessage: text("offtopic_message"),

  // Birthdays
  isBirthdayEnabled: boolean("is_birthday_enabled").notNull().default(false),
  birthdayChannelId: varchar("birthday_channel_id", { length: 20 }),
  birthdayRoleId: varchar("birthday_role_id", { length: 20 }),
  birthdayMessage: text("birthday_message"),
  birthdayTimezone: text("birthday_timezone").notNull().default("America/New_York"),
  lastBirthdayCheckDate: text("last_birthday_check_date"),

  // Academic deadlines
  isDeadlinesEnabled: boolean("is_deadlines_enabled").notNull().default(false),
  deadlinesChannelId: varchar("deadlines_channel_id", { length: 20 }),
  deadlineCategories: text("deadline_categories", { enum: DEADLINE_CATEGORIES }).array().notNull().default([...DEADLINE_CATEGORIES]),
  lastDeadlinesCheckDate: text("last_deadlines_check_date"), // bot-managed, YYYY-MM-DD in Eastern time

  // Campus events
  isEventsEnabled: boolean("is_events_enabled").notNull().default(false),
  eventsChannelId: varchar("events_channel_id", { length: 20 }),
  eventsDay: integer("events_day").notNull().default(1), // 0 is Sunday
  lastEventsPostDate: text("last_events_post_date"), // bot-managed, YYYY-MM-DD in Eastern time

  // YouTube Notifications
  isYoutubeEnabled: boolean("is_youtube_enabled").notNull().default(false),

  // XP / Leveling
  isXpEnabled: boolean("is_xp_enabled").notNull().default(false),
  xpMin: integer("xp_min").notNull().default(15),
  xpMax: integer("xp_max").notNull().default(25),
  xpCooldownSeconds: integer("xp_cooldown_seconds").notNull().default(60),
  xpLevelupChannelId: varchar("xp_levelup_channel_id", { length: 20 }),
  xpExcludedChannelIds: text("xp_excluded_channel_ids").array().notNull().default([]),
  xpExcludedRoleIds: text("xp_excluded_role_ids").array().notNull().default([]),
  isLeaderboardPublic: boolean("is_leaderboard_public").notNull().default(true),

  // Meta
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export type GuildRow = typeof guilds.$inferSelect;

export const verifications = pgTable("verifications", {
  id: uuid("id").primaryKey().defaultRandom(),
  discordId: varchar("discord_id", { length: 20 }).notNull(),
  guildId: varchar("guild_id", { length: 20 }).notNull(),
  email: text("email").notNull(),
  code: varchar("code", { length: 6 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
}, (table) => [
  index("verif_discord_guild_idx").on(table.discordId, table.guildId),
  index("verif_expires_idx").on(table.expiresAt),
]);

export const suggestions = pgTable("suggestions", {
  id: uuid("id").primaryKey().defaultRandom(),
  guildId: varchar("guild_id", { length: 20 }).notNull(),
  discordId: varchar("discord_id", { length: 20 }).notNull(),
  discordUsername: text("discord_username").notNull(),
  suggestion: text("suggestion").notNull(),
  status: text("status").notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("suggestions_guild_idx").on(table.guildId),
  index("suggestions_guild_created_idx").on(table.guildId, table.createdAt),
]);

export const guildAdmins = pgTable("guild_admins", {
  id: uuid("id").primaryKey().defaultRandom(),
  guildId: varchar("guild_id", { length: 20 }).notNull(),
  discordId: varchar("discord_id", { length: 20 }).notNull(),
  permissions: text("permissions").array().notNull().default([]),
  addedBy: varchar("added_by", { length: 20 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  unique("guild_admins_guild_id_discord_id_unique").on(table.guildId, table.discordId),
  index("guild_admins_discord_idx").on(table.discordId),
]);

export const scheduledMessages = pgTable("scheduled_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  guildId: varchar("guild_id", { length: 20 }).notNull(),
  channelId: varchar("channel_id", { length: 20 }).notNull(),
  message: text("message").notNull(),
  cronExpression: text("cron_expression").notNull(),
  timezone: text("timezone").notNull().default("America/New_York"),
  isEnabled: boolean("is_enabled").notNull().default(true),
  isEmbed: boolean("is_embed").notNull().default(false),
  embedColor: varchar("embed_color", { length: 7 }),
  embedTitle: text("embed_title"),
  lastRunAt: timestamp("last_run_at", { withTimezone: true }),
  nextRunAt: timestamp("next_run_at", { withTimezone: true }),
  createdBy: varchar("created_by", { length: 20 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  index("scheduled_messages_guild_idx").on(table.guildId),
]);

/**
 * Legacy and unused: nothing in this repo reads or writes sync_flags any more (the bot's
 * caches are now invalidated through its webhook server). Kept so `db:push` does not drop
 * the production table; removing it is a separate schema change that needs approval.
 */
export const syncFlags = pgTable("sync_flags", {
  id: uuid("id").primaryKey().defaultRandom(),
  key: text("key").notNull().unique(),
  dirty: boolean("dirty").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const authTokens = pgTable("auth_tokens", {
  id: uuid("id").primaryKey().defaultRandom(),
  discordId: varchar("discord_id", { length: 20 }).notNull(),
  token: varchar("token", { length: 64 }).notNull().unique(),
  commandInteractionId: text("command_interaction_id"),
  used: boolean("used").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
}, (table) => [
  index("auth_tokens_token_idx").on(table.token),
  index("auth_tokens_expires_idx").on(table.expiresAt),
]);

export const userXp = pgTable("user_xp", {
  id: uuid("id").primaryKey().defaultRandom(),
  guildId: varchar("guild_id", { length: 20 }).notNull(),
  discordId: varchar("discord_id", { length: 20 }).notNull(),
  totalXp: integer("total_xp").notNull().default(0),
  level: integer("level").notNull().default(0),
  messageCount: integer("message_count").notNull().default(0),
  xpMessageCount: integer("xp_message_count").notNull().default(0),
  lastMessageAt: timestamp("last_message_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  unique("user_xp_guild_id_discord_id_unique").on(table.guildId, table.discordId),
  index("user_xp_leaderboard_idx").on(table.guildId, table.totalXp),
]);

/**
 * Discord names and avatars the web app resolved, so a leaderboard load reads them in one query
 * instead of calling Discord once per user. Written only by the web app; a row older than a day is refreshed.
 */
export const discordUserCache = pgTable("discord_user_cache", {
  id: uuid("id").primaryKey().defaultRandom(),
  discordId: varchar("discord_id", { length: 20 }).notNull().unique(),
  username: text("username").notNull(),
  displayName: text("display_name").notNull(),
  avatarUrl: text("avatar_url"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const youtubeSubscriptions = pgTable("youtube_subscriptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  guildId: varchar("guild_id", { length: 20 }).notNull(),
  youtubeChannelId: varchar("youtube_channel_id", { length: 100 }).notNull(),
  youtubeChannelName: varchar("youtube_channel_name", { length: 200 }),
  notifyChannelId: varchar("notify_channel_id", { length: 20 }).notNull(),
  customMessage: text("custom_message"),
  lastVideoId: text("last_video_id"),
  isEnabled: boolean("is_enabled").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  unique("youtube_subs_guild_channel_unique").on(table.guildId, table.youtubeChannelId),
  index("youtube_subs_guild_idx").on(table.guildId),
]);

export const xpArchives = pgTable("xp_archives", {
  id: uuid("id").primaryKey().defaultRandom(),
  guildId: varchar("guild_id", { length: 20 }).notNull(),
  archivedBy: varchar("archived_by", { length: 20 }).notNull(),
  reason: text("reason"),
  data: jsonb("data").notNull(),
  userCount: integer("user_count").notNull(),
  totalXpSum: integer("total_xp_sum").notNull(),
  restoredAt: timestamp("restored_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("xp_archives_guild_idx").on(table.guildId),
]);

/**
 * Messages that members reported to a server's staff. IDs only: the reported text and the reporter's note are in the
 * staff post alone, so deleting that post deletes them. The bot deletes rows after REPORT_RETENTION_DAYS.
 */
export const reports = pgTable("reports", {
  id: uuid("id").primaryKey().defaultRandom(),
  guildId: varchar("guild_id", { length: 20 }).notNull(),
  reporterId: varchar("reporter_id", { length: 20 }).notNull(),
  reportedUserId: varchar("reported_user_id", { length: 20 }).notNull(),
  channelId: varchar("channel_id", { length: 20 }).notNull(),
  messageId: varchar("message_id", { length: 20 }).notNull(),
  status: text("status", { enum: REPORT_STATUSES }).notNull().default("open"),
  handledBy: varchar("handled_by", { length: 20 }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  unique("reports_message_reporter_unique").on(table.guildId, table.messageId, table.reporterId),
  index("reports_created_idx").on(table.createdAt),
]);

/** Drexel's academic calendar as the bot last read it. The bot replaces a source page's rows as a whole. */
export const academicDates = pgTable("academic_dates", {
  id: uuid("id").primaryKey().defaultRandom(),
  sourceUrl: text("source_url").notNull(),
  term: text("term").notNull(),
  startDate: varchar("start_date", { length: 10 }).notNull(), // YYYY-MM-DD
  endDate: varchar("end_date", { length: 10 }).notNull(), // the start date again for a single day
  partOfTerm: text("part_of_term").notNull(),
  event: text("event").notNull(),
  category: text("category", { enum: DEADLINE_CATEGORIES }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("academic_dates_source_idx").on(table.sourceUrl),
]);
