import { describe, expect, it } from "vitest";
import { FIELD_SCOPE_MAP, requiredScopesForFields } from "@dragonbot/db/permissions";
import { guildSettingsUpdateSchema } from "@/lib/validators";
import { buildSettingsPatch } from "@/lib/settings-patch";
import type { GuildSettings } from "@/lib/guild-settings";

// The settings page's save request: the fields that changed, plus all of a feature's fields when the
// save turns it on. The PATCH body's key set decides which scopes the route demands, so every test
// pins Object.keys in order, not only values.

const PLAIN_FIELDS = [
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
];

/** Sent only when the channels and roles loaded. */
/** Also sent only with Discord data, after the honeypot channel, in the same group. */
const LATER_DISCORD_IDS = ["reportsChannelId", "deadlinesChannelId", "eventsChannelId"];

const DISCORD_IDS = [
  "verificationRoleId",
  "welcomeChannelId",
  "logChannelId",
  "introChannelId",
  "introRoleId",
  "modNotesChannelId",
  "xpLevelupChannelId",
  "birthdayChannelId",
  "birthdayRoleId",
];

function makeSettings(overrides: Partial<GuildSettings> = {}): GuildSettings {
  return {
    guildId: "100000000000000001",
    guildName: "Test Guild",
    verificationRoleId: "200000000000000001",
    isVerificationSyncEnabled: true,
    isBanSyncEnabled: false,
    welcomeChannelId: "300000000000000001",
    welcomeMessage: "Welcome {member} to {server}",
    isWelcomeEnabled: true,
    dmWelcomeMessage: null,
    isDmWelcomeEnabled: false,
    logChannelId: "300000000000000002",
    isLoggingEnabled: true,
    logEvents: ["member_join", "ban"],
    introChannelId: null,
    introRoleId: "200000000000000002",
    isIntroGateEnabled: false,
    introMinChars: 24,
    introMinWords: 5,
    introMinSubstantiveWords: 3,
    introUniqueWordRatio: 50,
    introMaxRepeatedCharPct: 50,
    modNotesChannelId: null,
    isHoneypotEnabled: false,
    honeypotChannelId: null,
    honeypotAction: "kick",
    isRepeatSpamEnabled: false,
    repeatSpamChannelCount: 3,
    repeatSpamMatchMode: "ignore_case",
    isSuggestionsEnabled: true,
    isAskEnabled: true,
    askSystemPrompt: null,
    offtopicImages: ["https://example.com/a.png"],
    offtopicMessage: "Off topic",
    isXpEnabled: false,
    xpMin: 15,
    xpMax: 25,
    xpCooldownSeconds: 60,
    xpLevelupChannelId: null,
    xpExcludedChannelIds: [],
    xpExcludedRoleIds: ["200000000000000003"],
    isLeaderboardPublic: true,
    isReportsEnabled: false,
    reportsChannelId: null,
    isDeadlinesEnabled: false,
    deadlinesChannelId: null,
    deadlineCategories: ["registration", "term", "coop", "graduation"],
    isEventsEnabled: false,
    eventsChannelId: null,
    eventsDay: 1,
    isBirthdayEnabled: false,
    birthdayChannelId: null,
    birthdayRoleId: null,
    birthdayMessage: null,
    birthdayTimezone: "America/New_York",
    ...overrides,
  };
}

const HP_CHANNEL = "300000000000000009";
const OTHER_CHANNEL = "300000000000000010";

const HONEYPOT_FIELDS = ["isHoneypotEnabled", "honeypotAction", "honeypotChannelId", "isRepeatSpamEnabled", "repeatSpamChannelCount", "repeatSpamMatchMode"] as const;
type HoneypotValues = Partial<Pick<GuildSettings, (typeof HONEYPOT_FIELDS)[number]>>;

/** One matrix row: the honeypot values saved, the values in the tab, and the honeypot fields sent. Every other setting is unchanged. */
function matrixLine(saved: HoneypotValues | null, edited: HoneypotValues, discord: boolean): string {
  const body = buildSettingsPatch(makeSettings(edited), saved && makeSettings(saved), discord);
  const isHoneypot = (k: string) => (HONEYPOT_FIELDS as readonly string[]).includes(k);
  expect(Object.keys(body).filter((k) => !isHoneypot(k))).toEqual(saved ? [] : discord ? [...PLAIN_FIELDS, ...DISCORD_IDS, ...LATER_DISCORD_IDS] : PLAIN_FIELDS);
  const sent = Object.keys(body).filter(isHoneypot);
  const shown = makeSettings(edited);
  for (const k of sent) expect(body[k]).toBe(shown[k as keyof GuildSettings]);
  const show = (values: object) => Object.values(values).map(String).join(" ");
  return `${saved ? show(saved) : "nothing"} -> ${show(edited)}${discord ? "" : " (no Discord data)"}: ${sent.join(" ") || "none"}`;
}

describe("buildSettingsPatch", () => {
  it("sends nothing when nothing changed", () => {
    for (const discord of [true, false]) expect(buildSettingsPatch(makeSettings(), makeSettings(), discord)).toEqual({});
  });

  // For every field, a value makeSettings() doesn't have; switches are turned off here and on below
  const EDITS: Partial<GuildSettings> = {
    verificationRoleId: null,
    welcomeChannelId: null,
    welcomeMessage: "Hi",
    dmWelcomeMessage: "Hi",
    logChannelId: null,
    logEvents: ["ban"],
    introChannelId: OTHER_CHANNEL,
    introRoleId: null,
    introMinChars: 0,
    introMinWords: 0,
    introMinSubstantiveWords: 0,
    introUniqueWordRatio: 0,
    introMaxRepeatedCharPct: 0,
    modNotesChannelId: OTHER_CHANNEL,
    honeypotChannelId: HP_CHANNEL,
    honeypotAction: "ban",
    repeatSpamChannelCount: 4,
    repeatSpamMatchMode: "exact",
    askSystemPrompt: "Be kind",
    offtopicImages: [],
    offtopicMessage: null,
    xpMin: 16,
    xpMax: 26,
    xpCooldownSeconds: 0,
    xpLevelupChannelId: OTHER_CHANNEL,
    xpExcludedChannelIds: [OTHER_CHANNEL],
    xpExcludedRoleIds: [],
    birthdayChannelId: OTHER_CHANNEL,
    birthdayRoleId: "200000000000000004",
    birthdayMessage: "Happy birthday",
    birthdayTimezone: "UTC",
    reportsChannelId: OTHER_CHANNEL,
    deadlinesChannelId: OTHER_CHANNEL,
    deadlineCategories: ["coop"],
    eventsChannelId: OTHER_CHANNEL,
    eventsDay: 0,
  };
  const SWITCHES = [
    "isVerificationSyncEnabled", "isBanSyncEnabled", "isWelcomeEnabled", "isDmWelcomeEnabled", "isLoggingEnabled", "isIntroGateEnabled",
    "isHoneypotEnabled", "isRepeatSpamEnabled", "isSuggestionsEnabled", "isAskEnabled", "isXpEnabled", "isBirthdayEnabled",
    "isLeaderboardPublic", "isReportsEnabled", "isDeadlinesEnabled", "isEventsEnabled",
  ] as const;

  it("the edits and switches below cover every setting", () => {
    const all = Object.keys(makeSettings()).filter((k) => k !== "guildId" && k !== "guildName");
    expect([...Object.keys(EDITS), ...SWITCHES].sort()).toEqual(all.sort());
  });

  it.each(Object.entries(EDITS))("a changed %s goes alone", (key, value) => {
    expect(buildSettingsPatch(makeSettings({ [key]: value }), makeSettings(), true)).toEqual({ [key]: value });
    const isDiscordId = [...DISCORD_IDS, "honeypotChannelId", ...LATER_DISCORD_IDS].includes(key);
    expect(buildSettingsPatch(makeSettings({ [key]: value }), makeSettings(), false)).toEqual(isDiscordId ? {} : { [key]: value });
  });

  it.each(SWITCHES)("turning %s off sends only the switch", (key) => {
    expect(buildSettingsPatch(makeSettings({ [key]: false }), makeSettings({ [key]: true }), true)).toEqual({ [key]: false });
  });

  // A save that turns a feature on sends what this tab shows for it, so that is what gets turned on
  const TURNED_ON: Record<(typeof SWITCHES)[number], string[]> = {
    isVerificationSyncEnabled: ["verificationRoleId"],
    isBanSyncEnabled: [],
    isWelcomeEnabled: ["welcomeMessage", "welcomeChannelId"],
    isDmWelcomeEnabled: ["dmWelcomeMessage"],
    isLoggingEnabled: ["logEvents", "logChannelId"],
    isIntroGateEnabled: ["introMinChars", "introMinWords", "introMinSubstantiveWords", "introUniqueWordRatio", "introMaxRepeatedCharPct", "introChannelId", "introRoleId"],
    isHoneypotEnabled: ["honeypotAction", "honeypotChannelId"],
    isRepeatSpamEnabled: ["repeatSpamChannelCount", "repeatSpamMatchMode"],
    isSuggestionsEnabled: [],
    isAskEnabled: ["askSystemPrompt"],
    isXpEnabled: ["xpMin", "xpMax", "xpCooldownSeconds", "xpExcludedChannelIds", "xpExcludedRoleIds", "xpLevelupChannelId"],
    isBirthdayEnabled: ["birthdayMessage", "birthdayTimezone", "birthdayChannelId", "birthdayRoleId"],
    isLeaderboardPublic: [],
    isReportsEnabled: ["reportsChannelId"],
    isDeadlinesEnabled: ["deadlineCategories", "deadlinesChannelId"],
    isEventsEnabled: ["eventsDay", "eventsChannelId"],
  };

  it.each(SWITCHES)("turning %s on sends all of that feature's fields, and needs only its scope", (key) => {
    const s = makeSettings({ [key]: true });
    const body = buildSettingsPatch(s, makeSettings({ [key]: false }), true);
    expect(Object.keys(body).sort()).toEqual([key, ...TURNED_ON[key]].sort());
    for (const k of Object.keys(body)) expect(body[k]).toBe(s[k as keyof GuildSettings]);
    expect(requiredScopesForFields(Object.keys(body))).toEqual([FIELD_SCOPE_MAP[key]]);
  });

  it("sends the changes of several panels together, and compares lists by value", () => {
    const saved = makeSettings();
    const s = makeSettings({ welcomeMessage: "Hi", xpMax: 30, logEvents: [...saved.logEvents] });
    expect(JSON.stringify(buildSettingsPatch(s, saved, true))).toBe('{"welcomeMessage":"Hi","xpMax":30}');
  });

  it("leaves out all honeypot fields when they equal the saved ones", () => {
    const s = makeSettings({ isHoneypotEnabled: true, honeypotAction: "ban", honeypotChannelId: HP_CHANNEL });
    const body = buildSettingsPatch(s, { ...s }, true);
    expect(Object.keys(body)).toEqual([]);
  });

  it("sends all three honeypot fields when the save turns it on with Discord data, even if action and channel are unchanged", () => {
    const saved = makeSettings({ isHoneypotEnabled: false, honeypotAction: "kick", honeypotChannelId: HP_CHANNEL });
    const s = { ...saved, isHoneypotEnabled: true };
    const body = buildSettingsPatch(s, saved, true);
    expect(Object.keys(body)).toEqual(["isHoneypotEnabled", "honeypotAction", "honeypotChannelId"]);
    expect(body.isHoneypotEnabled).toBe(true);
    expect(body.honeypotAction).toBe("kick");
    expect(body.honeypotChannelId).toBe(HP_CHANNEL);
  });

  it("turning it on without Discord data sends the flag and action but not the channel", () => {
    const saved = makeSettings({ honeypotChannelId: HP_CHANNEL });
    const body = buildSettingsPatch({ ...saved, isHoneypotEnabled: true }, saved, false);
    expect(Object.keys(body)).toEqual(["isHoneypotEnabled", "honeypotAction"]);
  });

  it("turning it off sends only the flag; the channel only when it changed", () => {
    const saved = makeSettings({ isHoneypotEnabled: true, honeypotAction: "ban", honeypotChannelId: HP_CHANNEL });
    const off = buildSettingsPatch({ ...saved, isHoneypotEnabled: false }, saved, true);
    expect(Object.keys(off)).toEqual(["isHoneypotEnabled"]);
    expect(off.isHoneypotEnabled).toBe(false);

    const offAndCleared = buildSettingsPatch({ ...saved, isHoneypotEnabled: false, honeypotChannelId: null }, saved, true);
    expect(Object.keys(offAndCleared)).toEqual(["isHoneypotEnabled", "honeypotChannelId"]);
    expect(offAndCleared.honeypotChannelId).toBeNull();
  });

  it("only the action changed while enabled: sends only honeypotAction", () => {
    const saved = makeSettings({ isHoneypotEnabled: true, honeypotAction: "kick", honeypotChannelId: HP_CHANNEL });
    const body = buildSettingsPatch({ ...saved, honeypotAction: "ban" }, saved, false);
    expect(Object.keys(body)).toEqual(["honeypotAction"]);
    expect(body.honeypotAction).toBe("ban");
  });

  it("only the channel changed: sent with Discord data, left out without", () => {
    const saved = makeSettings({ isHoneypotEnabled: true, honeypotChannelId: HP_CHANNEL });
    const s = { ...saved, honeypotChannelId: OTHER_CHANNEL };
    expect(Object.keys(buildSettingsPatch(s, saved, true))).toEqual(["honeypotChannelId"]);
    expect(Object.keys(buildSettingsPatch(s, saved, false))).toEqual([]);
  });

  it("sends every field when there are no saved settings to compare with", () => {
    const off = buildSettingsPatch(makeSettings(), null, true);
    expect(Object.keys(off)).toEqual([...PLAIN_FIELDS, "isHoneypotEnabled", "honeypotAction", "isRepeatSpamEnabled", "repeatSpamChannelCount", "repeatSpamMatchMode", ...DISCORD_IDS, "honeypotChannelId", ...LATER_DISCORD_IDS]);
    expect(off.isHoneypotEnabled).toBe(false);
    expect(off.honeypotChannelId).toBeNull();
    // A setting missing from the list of fields would never be saved
    expect(Object.keys(off).sort()).toEqual(Object.keys(makeSettings()).filter((k) => k !== "guildId" && k !== "guildName").sort());

    const on = buildSettingsPatch(makeSettings({ isHoneypotEnabled: true, honeypotChannelId: HP_CHANNEL }), null, false);
    expect(Object.keys(on)).toEqual([...PLAIN_FIELDS, "isHoneypotEnabled", "honeypotAction", "isRepeatSpamEnabled", "repeatSpamChannelCount", "repeatSpamMatchMode"]);
  });

  it("matches the snapshot over every honeypot combination", () => {
    const enabledStates = [true, false];
    const actions = ["kick", "ban"] as const;
    const chans = [null, HP_CHANNEL, OTHER_CHANNEL];
    const lines: string[] = [];
    for (const savedEnabled of enabledStates)
      for (const enabled of enabledStates)
        for (const savedAction of actions)
          for (const action of actions)
            for (const savedChan of chans)
              for (const chan of chans)
                for (const discord of [true, false])
                  for (const savedIsNull of [false, true]) {
                    const saved = savedIsNull
                      ? null
                      : { isHoneypotEnabled: savedEnabled, honeypotAction: savedAction, honeypotChannelId: savedChan };
                    lines.push(matrixLine(saved, { isHoneypotEnabled: enabled, honeypotAction: action, honeypotChannelId: chan }, discord));
                  }
    expect(lines).toHaveLength(576);
    expect([...new Set(lines)].join("\n")).toMatchSnapshot();
  });

  it("leaves out the repeated-message fields when they equal the saved ones", () => {
    const s = makeSettings({ isRepeatSpamEnabled: true, repeatSpamChannelCount: 5, repeatSpamMatchMode: "similar" });
    expect(Object.keys(buildSettingsPatch(s, { ...s }, false))).toEqual([]);
  });

  it("sends all three repeated-message fields when the save turns the check on, even if count and mode are unchanged", () => {
    const saved = makeSettings();
    const body = buildSettingsPatch({ ...saved, isRepeatSpamEnabled: true }, saved, true);
    expect(Object.keys(body)).toEqual(["isRepeatSpamEnabled", "repeatSpamChannelCount", "repeatSpamMatchMode"]);
    expect(body.isRepeatSpamEnabled).toBe(true);
    expect(body.repeatSpamChannelCount).toBe(3);
    expect(body.repeatSpamMatchMode).toBe("ignore_case");
  });

  it("turning the check off sends only its flag; a changed count or mode goes on its own", () => {
    const saved = makeSettings({ isRepeatSpamEnabled: true });
    expect(Object.keys(buildSettingsPatch({ ...saved, isRepeatSpamEnabled: false }, saved, false))).toEqual(["isRepeatSpamEnabled"]);
    expect(Object.keys(buildSettingsPatch({ ...saved, repeatSpamChannelCount: 4 }, saved, false))).toEqual(["repeatSpamChannelCount"]);
    expect(Object.keys(buildSettingsPatch({ ...saved, repeatSpamMatchMode: "exact" }, saved, false))).toEqual(["repeatSpamMatchMode"]);
  });

  it("matches the snapshot over every repeated-message combination, alongside a honeypot change", () => {
    const modes = ["exact", "ignore_case", "similar"] as const;
    const lines: string[] = [];
    for (const savedEnabled of [true, false])
      for (const enabled of [true, false])
        for (const savedCount of [2, 3])
          for (const count of [2, 3])
            for (const savedMode of modes)
              for (const mode of modes)
                for (const honeypotOn of [true, false])
                  for (const savedIsNull of [false, true]) {
                    const saved = savedIsNull
                      ? null
                      : { isRepeatSpamEnabled: savedEnabled, repeatSpamChannelCount: savedCount, repeatSpamMatchMode: savedMode };
                    const edited = {
                      isRepeatSpamEnabled: enabled,
                      repeatSpamChannelCount: count,
                      repeatSpamMatchMode: mode,
                      isHoneypotEnabled: honeypotOn,
                      honeypotChannelId: HP_CHANNEL,
                    };
                    lines.push(matrixLine(saved, edited, !savedIsNull));
                  }
    expect(lines).toHaveLength(576);
    expect([...new Set(lines)].join("\n")).toMatchSnapshot();
  });

  it("does not mutate its inputs and returns a fresh object", () => {
    const s = makeSettings({ isHoneypotEnabled: true });
    const saved = makeSettings();
    const sCopy = JSON.stringify(s);
    const savedCopy = JSON.stringify(saved);
    const a = buildSettingsPatch(s, saved, true);
    const b = buildSettingsPatch(s, saved, true);
    expect(a).not.toBe(b);
    expect(JSON.stringify(s)).toBe(sCopy);
    expect(JSON.stringify(saved)).toBe(savedCopy);
  });

  it("every key it can send is accepted by guildSettingsUpdateSchema and has a FIELD_SCOPE_MAP entry", () => {
    const s = makeSettings({ isHoneypotEnabled: true, honeypotChannelId: HP_CHANNEL, isRepeatSpamEnabled: true });
    const body = buildSettingsPatch(s, null, true);
    expect(body).toHaveProperty("repeatSpamMatchMode");
    const parsed = guildSettingsUpdateSchema.safeParse(body);
    expect(parsed.success).toBe(true);
    expect(Object.keys(parsed.data!).sort()).toEqual(Object.keys(body).sort());
    for (const k of Object.keys(body)) expect(FIELD_SCOPE_MAP[k as keyof typeof FIELD_SCOPE_MAP]).toBeDefined();
  });
});
