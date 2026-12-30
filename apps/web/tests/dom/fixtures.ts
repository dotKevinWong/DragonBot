// What the made-up API answers in the page tests.

const GUILD = "222222222222222222";
export const API = `/api/server/${GUILD}`;
export const DISCORD = {
  channels: [{ id: "300000000000000001", name: "general", type: "text" }, { id: "300000000000000002", name: "news", type: "text" }],
  roles: [{ id: "200000000000000001", name: "Verified", color: "#5865f2" }],
};
export const SETTINGS = {
  guildId: GUILD, guildName: "Test Guild", viewerScopes: ["*"],
  verificationRoleId: null, isVerificationSyncEnabled: false, isBanSyncEnabled: false,
  welcomeChannelId: "300000000000000001", welcomeMessage: "Hi {member}", isWelcomeEnabled: true, dmWelcomeMessage: null, isDmWelcomeEnabled: false,
  logChannelId: null, isLoggingEnabled: false, logEvents: [],
  introChannelId: null, introRoleId: null, isIntroGateEnabled: false, introMinChars: 24, introMinWords: 5,
  introMinSubstantiveWords: 3, introUniqueWordRatio: 50, introMaxRepeatedCharPct: 50,
  modNotesChannelId: null, isHoneypotEnabled: false, honeypotChannelId: null, honeypotAction: "kick",
  isRepeatSpamEnabled: false, repeatSpamChannelCount: 3, repeatSpamMatchMode: "ignore_case",
  isSuggestionsEnabled: true, isAskEnabled: false, askSystemPrompt: null, offtopicImages: ["https://example.com/a.png"], offtopicMessage: null,
  isXpEnabled: true, xpMin: 15, xpMax: 25, xpCooldownSeconds: 60, xpLevelupChannelId: null, xpExcludedChannelIds: ["300000000000000002"], xpExcludedRoleIds: [], isLeaderboardPublic: true,
  isReportsEnabled: false, reportsChannelId: null,
  isDeadlinesEnabled: false, deadlinesChannelId: null, deadlineCategories: ["registration", "term", "coop", "graduation"],
  isEventsEnabled: false, eventsChannelId: null, eventsDay: 1,
  isBirthdayEnabled: false, birthdayChannelId: null, birthdayRoleId: null, birthdayMessage: null, birthdayTimezone: "America/New_York",
  isYoutubeEnabled: false,
};
export const SCHEDULE = {
  id: "s1", guildId: GUILD, channelId: "300000000000000001", message: "Hello", cronExpression: "0 9 * * *", timezone: "UTC",
  isEnabled: true, isEmbed: false, embedColor: null, embedTitle: null, lastRunAt: null, createdBy: "u",
};
export const SUB = {
  id: "y1", guildId: GUILD, youtubeChannelId: "UC1", youtubeChannelName: "Chan", notifyChannelId: "300000000000000001",
  customMessage: null, lastVideoId: null, isEnabled: true,
};
export const SUGGESTIONS = [
  { id: "g1", guildId: GUILD, discordId: "1", discordUsername: "amy", suggestion: "More emoji", status: "pending", createdAt: "2026-01-02T03:04:05.000Z" },
  { id: "g2", guildId: GUILD, discordId: "2", discordUsername: "bo", suggestion: "Old", status: "archived", createdAt: "2026-01-01T00:00:00.000Z" },
];
export const PROFILE = {
  name: "Sam", pronouns: null, major: null, college: null, year: null, plan: null, description: null, coop1: null, coop2: null, coop3: null, clubs: [],
  birthMonth: 5, birthDay: 6, birthYear: null, isProfileDisabled: false, isVerified: true, verifiedAt: "2026-01-02T12:00:00.000Z",
};
