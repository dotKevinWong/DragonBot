// Types the server settings page and its components share. Type-only: nothing here
// reaches the browser bundle.

import type { GuildRow } from "@dragonbot/db/schema";

/**
 * Guild settings as the dashboard GET /api/server/[guildId] returns them, so a new settings column appears here by
 * itself. Left out: the row's id and timestamps, the columns only the bot writes, and isYoutubeEnabled, which the
 * settings page doesn't use.
 */
export type GuildSettings = Omit<
  GuildRow,
  | "id"
  | "createdAt"
  | "updatedAt"
  | "honeypotWarningChannelId"
  | "honeypotWarningMessageId"
  | "lastBirthdayCheckDate"
  | "lastDeadlinesCheckDate"
  | "lastEventsPostDate"
  | "isYoutubeEnabled"
>;

/** A channel as GET /api/server/[guildId]/discord returns it. The one client-side channel type (settings, schedules and YouTube pages). */
export interface DiscordChannel {
  id: string;
  name: string;
  type: string;
}

export interface DiscordRole {
  id: string;
  name: string;
  color: string;
}
