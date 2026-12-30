export const PERMISSION_SCOPES = [
  "verification",
  "welcome",
  "logging",
  "intro_gate",
  "moderation",
  "suggestions",
  "ai",
  "offtopic",
  "xp",
  "schedules",
  "birthday",
  "youtube",
  "campus",
  "managers",
  "*",
] as const;

export type PermissionScope = (typeof PERMISSION_SCOPES)[number];

/**
 * Maps guild settings field names → required permission scope (for web PATCH validation).
 * A field that isn't here needs full access. A web test checks that every field the settings API accepts is listed.
 */
export const FIELD_SCOPE_MAP: Record<string, PermissionScope> = {
  // Verification
  verificationRoleId: "verification",
  isVerificationSyncEnabled: "verification",
  // Moderation
  isBanSyncEnabled: "moderation",
  modNotesChannelId: "moderation",
  isReportsEnabled: "moderation",
  reportsChannelId: "moderation",
  // Honeypot: full access only (Manage Server or the "*" grant), because these decide who gets kicked or banned;
  // the repeated-message fields also decide who gets kicked
  isHoneypotEnabled: "*",
  honeypotChannelId: "*",
  honeypotAction: "*",
  isRepeatSpamEnabled: "*",
  repeatSpamChannelCount: "*",
  repeatSpamMatchMode: "*",
  // Welcome
  welcomeChannelId: "welcome",
  welcomeMessage: "welcome",
  isWelcomeEnabled: "welcome",
  dmWelcomeMessage: "welcome",
  isDmWelcomeEnabled: "welcome",
  // Logging
  logChannelId: "logging",
  isLoggingEnabled: "logging",
  logEvents: "logging",
  // Intro Gate
  introChannelId: "intro_gate",
  introRoleId: "intro_gate",
  isIntroGateEnabled: "intro_gate",
  introMinChars: "intro_gate",
  introMinWords: "intro_gate",
  introMinSubstantiveWords: "intro_gate",
  introUniqueWordRatio: "intro_gate",
  introMaxRepeatedCharPct: "intro_gate",
  // Suggestions
  isSuggestionsEnabled: "suggestions",
  // AI
  isAskEnabled: "ai",
  askSystemPrompt: "ai",
  // Off-Topic
  offtopicImages: "offtopic",
  offtopicMessage: "offtopic",
  // XP / Leveling
  isXpEnabled: "xp",
  xpMin: "xp",
  xpMax: "xp",
  xpCooldownSeconds: "xp",
  xpLevelupChannelId: "xp",
  xpExcludedChannelIds: "xp",
  xpExcludedRoleIds: "xp",
  isLeaderboardPublic: "xp",
  // Birthdays
  isBirthdayEnabled: "birthday",
  birthdayChannelId: "birthday",
  birthdayRoleId: "birthday",
  birthdayMessage: "birthday",
  birthdayTimezone: "birthday",
  // YouTube
  isYoutubeEnabled: "youtube",
  // Campus: academic deadlines and events
  isDeadlinesEnabled: "campus",
  deadlinesChannelId: "campus",
  deadlineCategories: "campus",
  isEventsEnabled: "campus",
  eventsChannelId: "campus",
  eventsDay: "campus",
};

/**
 * Whether a list of granted scopes allows `scope`.
 * An empty grant list allows nothing. A "*" grant allows everything.
 * With no scope (or an empty one) any non-empty grant allows it: that is read access.
 * Otherwise the exact scope must be granted (case-sensitive).
 */
export function grantsScope(grants: readonly string[], scope?: string): boolean {
  if (grants.length === 0) return false;
  if (grants.includes("*")) return true;
  if (!scope) return true;
  return grants.includes(scope);
}

/**
 * The scopes the settings fields need, mapped through FIELD_SCOPE_MAP.
 * An unmapped field needs "*" (full access); each scope appears once, in first-seen order.
 */
export function requiredScopesForFields(fields: Iterable<string>): string[] {
  const requiredScopes = new Set<string>();
  for (const field of fields) {
    requiredScopes.add(Object.hasOwn(FIELD_SCOPE_MAP, field) ? FIELD_SCOPE_MAP[field]! : "*");
  }
  return [...requiredScopes];
}

/**
 * The required scopes the caller lacks, in the order given.
 * A "*" grant lacks nothing. Otherwise a required "*" is reported as "*".
 */
export function missingScopes(required: Iterable<string>, grants: readonly string[]): string[] {
  if (grants.includes("*")) return [];
  return [...required].filter((scope) => !grants.includes(scope));
}
