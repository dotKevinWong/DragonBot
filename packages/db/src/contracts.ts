// Values shared by the bot and the web app. This module has no imports, so any
// code, including a client component, can import it through "@dragonbot/db/contracts".

/** Log event types a guild can enable. The order is the dashboard checkbox order. */
export const LOG_EVENTS = [
  "member_join",
  "member_leave",
  "message_delete",
  "message_edit",
  "role_change",
  "nickname_change",
  "voice_activity",
  "kick",
  "ban",
] as const;

export type LogEventType = (typeof LOG_EVENTS)[number];

/** Every status a suggestion can have (the API accepts all five). */
export const SUGGESTION_STATUSES = ["pending", "approved", "rejected", "completed", "archived"] as const;

export type SuggestionStatus = (typeof SUGGESTION_STATUSES)[number];

// The regexes below have no g or y flag, so .test() keeps no state between calls.

/** A Discord snowflake ID: 17 to 20 digits. */
export const DISCORD_SNOWFLAKE_RE = /^[0-9]{17,20}$/;

/** A UUID, any letter case. */
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A whole YouTube channel ID: "UC" and 22 word or dash characters. */
export const YOUTUBE_CHANNEL_ID_RE = /^UC[\w-]{22}$/;

/** The months in English, January first. */
export const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;

/** The most days each month has, January first. February has 29: a birthday can be on 29 February. */
export const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

/** The mailbox behind an address: in lowercase and without a `+tag`, which mail systems deliver to the same place. */
export function mailboxOf(address: string): string {
  return address.trim().toLowerCase().replace(/\+[^@]*@/, "@");
}

/** The kinds of dates in Drexel's academic calendar, in the order the dashboard lists them. */
export const DEADLINE_CATEGORIES = ["registration", "term", "coop", "graduation"] as const;

export type DeadlineCategory = (typeof DEADLINE_CATEGORIES)[number];

/** Every status a report to moderators can have. */
export const REPORT_STATUSES = ["open", "claimed", "closed"] as const;

export type ReportStatus = (typeof REPORT_STATUSES)[number];

/** Reports are deleted this many days after they were made. */
export const REPORT_RETENTION_DAYS = 90;
