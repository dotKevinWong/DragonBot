import { describe, expect, it } from "vitest";
import { FIELD_SCOPE_MAP } from "@dragonbot/db/permissions";
import { cronExpressionSchema, DISCORD_SNOWFLAKE_RE, guildSettingsUpdateSchema, profileUpdateSchema } from "@/lib/validators";

// Characterization of the shared contracts the settings validator relies on (D4, P17).

const LOG_EVENTS = [
  "member_join", "member_leave", "message_delete", "message_edit",
  "role_change", "nickname_change", "voice_activity", "kick", "ban",
];

describe("guildSettingsUpdateSchema and FIELD_SCOPE_MAP", () => {
  it("list the same fields, so every setting has a permission scope", () => {
    const accepted = Object.keys(guildSettingsUpdateSchema.innerType().shape);
    expect(accepted.length).toBeGreaterThan(40);
    expect(accepted.filter((field) => !Object.hasOwn(FIELD_SCOPE_MAP, field))).toEqual([]);
    expect(Object.keys(FIELD_SCOPE_MAP).filter((field) => !accepted.includes(field))).toEqual([]);
  });
});

describe("guildSettingsUpdateSchema logEvents", () => {
  it("accepts each of the nine log events, alone and all together", () => {
    for (const e of LOG_EVENTS) {
      expect(guildSettingsUpdateSchema.safeParse({ logEvents: [e] }).success).toBe(true);
    }
    expect(guildSettingsUpdateSchema.safeParse({ logEvents: LOG_EVENTS }).data).toEqual({ logEvents: LOG_EVENTS });
  });

  it("rejects an unknown or empty event and pins the zod issue", () => {
    for (const bad of ["bogus", "", "Kick"]) {
      expect(guildSettingsUpdateSchema.safeParse({ logEvents: [bad] }).success).toBe(false);
    }
    const res = guildSettingsUpdateSchema.safeParse({ logEvents: ["bogus"] });
    expect(res.success).toBe(false);
    expect(res.error!.issues).toEqual([
      {
        received: "bogus",
        code: "invalid_enum_value",
        options: LOG_EVENTS,
        path: ["logEvents", 0],
        message: `Invalid enum value. Expected ${LOG_EVENTS.map((e) => `'${e}'`).join(" | ")}, received 'bogus'`,
      },
    ]);
  });
});

describe("guildSettingsUpdateSchema snowflake fields", () => {
  it("accepts 17 and 20 digits and rejects 16, 21 and non-digits", () => {
    const ok = (v: string) => guildSettingsUpdateSchema.safeParse({ logChannelId: v }).success;
    expect(ok("1".repeat(17))).toBe(true);
    expect(ok("1".repeat(20))).toBe(true);
    expect(ok("1".repeat(16))).toBe(false);
    expect(ok("1".repeat(21))).toBe(false);
    expect(ok("1234567890123456a")).toBe(false);
    expect(guildSettingsUpdateSchema.safeParse({ xpExcludedRoleIds: ["1".repeat(18), "x"] }).success).toBe(false);
  });

  it("pins the zod issue for a bad snowflake", () => {
    const res = guildSettingsUpdateSchema.safeParse({ welcomeChannelId: "123" });
    expect(res.error!.issues).toEqual([
      { validation: "regex", code: "invalid_string", message: "Invalid", path: ["welcomeChannelId"] },
    ]);
  });
});

describe("guildSettingsUpdateSchema lists", () => {
  it.each([["offtopicImages", "https://example.com/a.png"], ["xpExcludedChannelIds", "1".repeat(18)], ["xpExcludedRoleIds", "1".repeat(18)]])("%s holds up to 1000, more than a Discord server can have", (field, value) => {
    expect(guildSettingsUpdateSchema.safeParse({ [field]: Array(1000).fill(value) }).success).toBe(true);
    expect(guildSettingsUpdateSchema.safeParse({ [field]: Array(1001).fill(value) }).success).toBe(false);
  });
});

describe("profileUpdateSchema description", () => {
  it("holds up to 1024 characters, what /whois can show", () => {
    expect(profileUpdateSchema.safeParse({ description: "x".repeat(1024) }).success).toBe(true);
    expect(profileUpdateSchema.safeParse({ description: "x".repeat(1025) }).success).toBe(false);
  });
});

describe("profileUpdateSchema birthday", () => {
  it("accepts each month's last day, with 29 February, and no later one", () => {
    const lastDays = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    lastDays.forEach((birthDay, i) => {
      expect(profileUpdateSchema.safeParse({ birthMonth: i + 1, birthDay }).success).toBe(true);
      expect(profileUpdateSchema.safeParse({ birthMonth: i + 1, birthDay: birthDay + 1 }).success).toBe(false);
    });
  });
});

describe("cronExpressionSchema", () => {
  it.each(["0 9 * * *", "*/15 * * * *", "0-30/10 9,17 1-7 */3 *", "5/10 9 * * *", "0-59/5,7 9 * * 5-7", "08 09 * * 0,7", " 0  9 * * 1 "])("accepts %j", (cron) => {
    expect(cronExpressionSchema.safeParse(cron).success).toBe(true);
  });

  it.each([
    "0 9 * *", "60 9 * * *", "0 24 * * *", "0 9 0 * *", "0 9 * 13 *", "0 9 * * 8", "0 9 * * 5-8", "0 9 * * 5-2", "*/0 9 * * *", "*/60 9 * * *",
    // Forms the bot's scheduler can't read
    "0/5-6/0 9 * * *", "0/0-99 9 * * *", "1--5 9 * * *", "0, 9 * * *", "1-2-3 9 * * *", "*/5/2 9 * * *", "5* 9 * * *", "0 9 * * 1-5/0",
  ])("refuses %j", (cron) => {
    expect(cronExpressionSchema.safeParse(cron).success).toBe(false);
  });
});

describe("DISCORD_SNOWFLAKE_RE", () => {
  it("is the anchored 17-20 digit pattern with no flags", () => {
    expect(DISCORD_SNOWFLAKE_RE.source).toBe("^[0-9]{17,20}$");
    expect(DISCORD_SNOWFLAKE_RE.flags).toBe("");
  });
});

describe("guildSettingsUpdateSchema honeypotAction", () => {
  it("accepts kick and ban only", () => {
    expect(guildSettingsUpdateSchema.safeParse({ honeypotAction: "kick" }).success).toBe(true);
    expect(guildSettingsUpdateSchema.safeParse({ honeypotAction: "ban" }).success).toBe(true);
    expect(guildSettingsUpdateSchema.safeParse({ honeypotAction: "mute" }).success).toBe(false);
  });
});
