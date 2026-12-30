import { z } from "zod";
import {
  HONEYPOT_ACTIONS,
  REPEAT_SPAM_MATCH_MODES,
  REPEAT_SPAM_MIN_CHANNELS,
  REPEAT_SPAM_MAX_CHANNELS,
} from "@dragonbot/db/honeypot";
import { DAYS_IN_MONTH, DEADLINE_CATEGORIES, DISCORD_SNOWFLAKE_RE, LOG_EVENTS } from "@dragonbot/db/contracts";
import { PROFILE_DESCRIPTION_MAX } from "./text-limits";

/** One part of a cron field: "*", a number or a range, each with an optional step. As in the bot's utils/cron.ts. */
const CRON_PART_RE = /^(?:\*|(\d{1,2})(?:-(\d{1,2}))?)(?:\/(\d{1,3}))?$/;

/** Checks one field of a cron expression: a list of parts, each within the field's range. */
function isValidCronField(value: string, min: number, max: number): boolean {
  return value.split(",").every((part) => {
    const match = CRON_PART_RE.exec(part);
    if (!match) return false;
    const [, first, last, step] = match;
    if (step !== undefined && (Number(step) < 1 || (first === undefined && Number(step) > max))) return false;
    const start = Number(first ?? min);
    const end = Number(last ?? first ?? max);
    return start >= min && end <= max && start <= end;
  });
}

export { DISCORD_SNOWFLAKE_RE };

export const cronExpressionSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(
    /^[\d*\/,-]+\s+[\d*\/,-]+\s+[\d*\/,-]+\s+[\d*\/,-]+\s+[\d*\/,-]+$/,
    "Invalid cron expression (expected 5 fields)",
  )
  .refine(
    (expr) => {
      // This runs even when the pattern above didn't match
      const fields = expr.trim().split(/\s+/);
      const [minute, hour, dom, month, dow] = fields;
      return (
        fields.length === 5 &&
        isValidCronField(minute, 0, 59) &&
        isValidCronField(hour, 0, 23) &&
        isValidCronField(dom, 1, 31) &&
        isValidCronField(month, 1, 12) &&
        isValidCronField(dow, 0, 7)
      );
    },
    "Cron field values out of range (minute 0-59, hour 0-23, dom 1-31, month 1-12, dow 0-7)",
  );

/** The issue for a plain scheduled message over Discord's limit. */
export const MESSAGE_TOO_LONG = { path: ["message"], message: "A message that isn't an embed can have at most 2000 characters" };

/** An IANA timezone this runtime knows. The bot schedules with it, so a wrong one must never be stored. */
export const timezoneSchema = z.string().max(50).refine(
  (val) => {
    try { Intl.DateTimeFormat(undefined, { timeZone: val }); return true; } catch { return false; }
  },
  { message: "Invalid IANA timezone" },
);

export const embedColorSchema = z
  .string()
  .regex(/^#[0-9A-Fa-f]{6}$/, "Invalid hex color (expected format: #RRGGBB)")
  .nullable()
  .optional();

export const profileUpdateSchema = z.object({
  name: z.string().trim().max(100).nullable().optional(),
  pronouns: z.string().trim().max(50).nullable().optional(),
  major: z.string().trim().max(100).nullable().optional(),
  college: z.string().trim().max(200).nullable().optional(),
  year: z.string().trim().max(50).nullable().optional(),
  plan: z.string().trim().max(100).nullable().optional(),
  description: z.string().trim().max(PROFILE_DESCRIPTION_MAX).nullable().optional(),
  coop1: z.string().trim().max(200).nullable().optional(),
  coop2: z.string().trim().max(200).nullable().optional(),
  coop3: z.string().trim().max(200).nullable().optional(),
  clubs: z.array(z.string().trim().max(100)).max(20).nullable().optional(),
  isProfileDisabled: z.boolean().optional(),
  // Birthday
  birthMonth: z.number().int().min(1).max(12).nullable().optional(),
  birthDay: z.number().int().min(1).max(31).nullable().optional(),
  birthYear: z.number().int().min(1900).max(new Date().getFullYear()).nullable().optional(),
}).refine((data) => {
  // Validate birthDay against the month's max days
  if (data.birthMonth != null && data.birthDay != null) {
    if (data.birthDay > DAYS_IN_MONTH[data.birthMonth - 1]!) return false;
  }
  // If one is set, both must be set (no orphaned fields)
  if ((data.birthMonth == null) !== (data.birthDay == null)) return false;
  return true;
}, { message: "Invalid birthday: check month/day combination", path: ["birthDay"] });

const discordId = z.string().regex(DISCORD_SNOWFLAKE_RE);

/** The most a list setting holds: more than the 500 channels or 250 roles a Discord server can have. */
const MAX_LIST = 1000;

export const guildSettingsUpdateSchema = z.object({
  verificationRoleId: discordId.nullable().optional(),
  isVerificationSyncEnabled: z.boolean().optional(),
  isBanSyncEnabled: z.boolean().optional(),
  welcomeChannelId: discordId.nullable().optional(),
  welcomeMessage: z.string().max(2000).nullable().optional(),
  isWelcomeEnabled: z.boolean().optional(),
  dmWelcomeMessage: z.string().max(2000).nullable().optional(),
  isDmWelcomeEnabled: z.boolean().optional(),
  logChannelId: discordId.nullable().optional(),
  isLoggingEnabled: z.boolean().optional(),
  logEvents: z.array(z.enum(LOG_EVENTS)).optional(),
  introChannelId: discordId.nullable().optional(),
  introRoleId: discordId.nullable().optional(),
  isIntroGateEnabled: z.boolean().optional(),
  introMinChars: z.number().int().min(0).max(10000).optional(),
  introMinWords: z.number().int().min(0).max(1000).optional(),
  introMinSubstantiveWords: z.number().int().min(0).max(100).optional(),
  introUniqueWordRatio: z.number().int().min(0).max(100).optional(),
  introMaxRepeatedCharPct: z.number().int().min(0).max(100).optional(),
  modNotesChannelId: discordId.nullable().optional(),
  isReportsEnabled: z.boolean().optional(),
  reportsChannelId: discordId.nullable().optional(),
  isSuggestionsEnabled: z.boolean().optional(),
  isAskEnabled: z.boolean().optional(),
  askSystemPrompt: z.string().max(4000).nullable().optional(),
  offtopicImages: z.array(z.string().url()).max(MAX_LIST).optional(),
  offtopicMessage: z.string().max(2000).nullable().optional(),
  // XP / Leveling
  isXpEnabled: z.boolean().optional(),
  xpMin: z.number().int().min(1).max(1000).optional(),
  xpMax: z.number().int().min(1).max(1000).optional(),
  xpCooldownSeconds: z.number().int().min(0).max(3600).optional(),
  xpLevelupChannelId: discordId.nullable().optional(),
  xpExcludedChannelIds: z.array(discordId).max(MAX_LIST).optional(),
  xpExcludedRoleIds: z.array(discordId).max(MAX_LIST).optional(),
  isLeaderboardPublic: z.boolean().optional(),
  // Campus: academic deadlines and events (the dates of the last posts are written only by the bot)
  isDeadlinesEnabled: z.boolean().optional(),
  deadlinesChannelId: discordId.nullable().optional(),
  deadlineCategories: z.array(z.enum(DEADLINE_CATEGORIES)).max(DEADLINE_CATEGORIES.length).optional(),
  isEventsEnabled: z.boolean().optional(),
  eventsChannelId: discordId.nullable().optional(),
  eventsDay: z.number().int().min(0).max(6).optional(),
  // YouTube Notifications
  isYoutubeEnabled: z.boolean().optional(),
  // Honeypot (the warning channel and message IDs are written only by the bot)
  isHoneypotEnabled: z.boolean().optional(),
  honeypotChannelId: discordId.nullable().optional(),
  honeypotAction: z.enum(HONEYPOT_ACTIONS).optional(),
  isRepeatSpamEnabled: z.boolean().optional(),
  repeatSpamChannelCount: z.number().int().min(REPEAT_SPAM_MIN_CHANNELS).max(REPEAT_SPAM_MAX_CHANNELS).optional(),
  repeatSpamMatchMode: z.enum(REPEAT_SPAM_MATCH_MODES).optional(),
  // Birthdays
  isBirthdayEnabled: z.boolean().optional(),
  birthdayChannelId: discordId.nullable().optional(),
  birthdayRoleId: discordId.nullable().optional(),
  birthdayMessage: z.string().max(2000).nullable().optional(),
  birthdayTimezone: timezoneSchema.optional(),
}).refine((data) => {
  if (data.xpMin !== undefined && data.xpMax !== undefined) {
    return data.xpMin <= data.xpMax;
  }
  return true;
}, { message: "xpMin cannot be greater than xpMax", path: ["xpMin"] });

/** Leaderboard paging query (?offset=&limit=). Without either, the first 100 rows, as before paging existed. */
export const leaderboardPageSchema = z.object({
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(100),
});

export type LeaderboardPage = z.infer<typeof leaderboardPageSchema>;

/** Reads the paging query from a request URL; null when a value is present but invalid. */
export function parseLeaderboardPage(url: string): LeaderboardPage | null {
  const q = new URL(url).searchParams;
  const parsed = leaderboardPageSchema.safeParse({
    offset: q.get("offset") ?? undefined,
    limit: q.get("limit") ?? undefined,
  });
  return parsed.success ? parsed.data : null;
}
