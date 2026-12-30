import type { GuildSettings } from "./guild-settings";

type SettingKey = Exclude<keyof GuildSettings, "guildId" | "guildName">;

/** The settings a save can send, in the order it sends them. */
const PLAIN_FIELDS: readonly SettingKey[] = [
  "isVerificationSyncEnabled",
  "isBanSyncEnabled",
  "welcomeMessage",
  "isWelcomeEnabled",
  "dmWelcomeMessage",
  "isDmWelcomeEnabled",
  "isLoggingEnabled",
  "logEvents",
  "isIntroGateEnabled",
  "introMinChars",
  "introMinWords",
  "introMinSubstantiveWords",
  "introUniqueWordRatio",
  "introMaxRepeatedCharPct",
  "isSuggestionsEnabled",
  "isAskEnabled",
  "askSystemPrompt",
  "offtopicImages",
  "offtopicMessage",
  "isXpEnabled",
  "xpMin",
  "xpMax",
  "xpCooldownSeconds",
  "xpExcludedChannelIds",
  "xpExcludedRoleIds",
  "isLeaderboardPublic",
  "isReportsEnabled",
  "isDeadlinesEnabled",
  "deadlineCategories",
  "isEventsEnabled",
  "eventsDay",
  "isBirthdayEnabled",
  "birthdayMessage",
  "birthdayTimezone",
  "isHoneypotEnabled",
  "honeypotAction",
  "isRepeatSpamEnabled",
  "repeatSpamChannelCount",
  "repeatSpamMatchMode",
];

/** Role and channel IDs: sent after the others, and only when Discord's lists loaded, so a failed load can't clear them. */
const DISCORD_ID_FIELDS: readonly SettingKey[] = [
  "verificationRoleId",
  "welcomeChannelId",
  "logChannelId",
  "introChannelId",
  "introRoleId",
  "modNotesChannelId",
  "xpLevelupChannelId",
  "birthdayChannelId",
  "birthdayRoleId",
  "honeypotChannelId",
  "reportsChannelId",
  "deadlinesChannelId",
  "eventsChannelId",
];

/** Each on/off switch and the settings it turns on. All of them need the switch's own scope. */
const FEATURE_FIELDS: Partial<Record<SettingKey, readonly SettingKey[]>> = {
  isVerificationSyncEnabled: ["verificationRoleId"],
  isWelcomeEnabled: ["welcomeChannelId", "welcomeMessage"],
  isDmWelcomeEnabled: ["dmWelcomeMessage"],
  isLoggingEnabled: ["logChannelId", "logEvents"],
  isIntroGateEnabled: [
    "introChannelId",
    "introRoleId",
    "introMinChars",
    "introMinWords",
    "introMinSubstantiveWords",
    "introUniqueWordRatio",
    "introMaxRepeatedCharPct",
  ],
  isHoneypotEnabled: ["honeypotChannelId", "honeypotAction"],
  isRepeatSpamEnabled: ["repeatSpamChannelCount", "repeatSpamMatchMode"],
  isAskEnabled: ["askSystemPrompt"],
  isXpEnabled: ["xpMin", "xpMax", "xpCooldownSeconds", "xpLevelupChannelId", "xpExcludedChannelIds", "xpExcludedRoleIds"],
  isReportsEnabled: ["reportsChannelId"],
  isDeadlinesEnabled: ["deadlinesChannelId", "deadlineCategories"],
  isEventsEnabled: ["eventsChannelId", "eventsDay"],
  isBirthdayEnabled: ["birthdayChannelId", "birthdayRoleId", "birthdayMessage", "birthdayTimezone"],
};

/** Whether a setting differs from the saved one (lists by value). Everything differs from no saved settings. */
export function settingChanged(settings: GuildSettings, saved: GuildSettings | null, key: keyof GuildSettings): boolean {
  return JSON.stringify(settings[key]) !== JSON.stringify(saved?.[key]);
}

/**
 * The PATCH /api/server/[guildId] body the settings page sends on save: the settings this tab changed.
 * The route checks a scope for every key in the body, so a manager with one scope can save that scope's
 * panel, and a tab loaded before another admin's change doesn't put the old values back.
 * A save that turns a feature on also sends that feature's other settings, changed or not, so what gets
 * turned on is what this tab shows.
 *
 * @param settings       the settings as edited in this tab
 * @param saved          the settings as last loaded or saved (null before the first load: everything is sent)
 * @param hasDiscordData whether channels or roles loaded from Discord
 */
export function buildSettingsPatch(
  settings: GuildSettings,
  saved: GuildSettings | null,
  hasDiscordData: boolean,
): Record<string, unknown> {
  const turnedOn = new Set<SettingKey>();
  for (const [key, fields] of Object.entries(FEATURE_FIELDS) as [SettingKey, readonly SettingKey[]][]) {
    if (settings[key] && !saved?.[key]) for (const field of fields) turnedOn.add(field);
  }

  const patch: Record<string, unknown> = {};
  for (const key of hasDiscordData ? [...PLAIN_FIELDS, ...DISCORD_ID_FIELDS] : PLAIN_FIELDS) {
    if (turnedOn.has(key) || settingChanged(settings, saved, key)) patch[key] = settings[key];
  }
  return patch;
}
