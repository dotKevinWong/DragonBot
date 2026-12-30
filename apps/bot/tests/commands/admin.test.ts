import { describe, it, expect, vi } from "vitest";
import { PermissionFlagsBits, type ChatInputCommandInteraction } from "discord.js";
import { PERMISSION_SCOPES } from "@dragonbot/db";
import command from "../../src/commands/admin.js";
import type { BotContext } from "../../src/types/context.js";
import { AppError, ErrorCode } from "../../src/types/errors.js";

// Pins /admin managers-add and managers-update: parsing, scope validation, the grant guard and the AppError catch.

const VALID = `Valid: \`${PERMISSION_SCOPES.join(", ")}\``;

interface Opts {
  sub: "managers-add" | "managers-update";
  perms: string;
  manageGuild?: boolean;
  hasManagersScope?: boolean;
  callerPerms?: string[];
  writeError?: Error;
}

function setup(o: Opts) {
  const target = { id: "t1", toString: () => "<@t1>" };
  const editReply = vi.fn(async (_arg: unknown) => undefined);
  const interaction = {
    guildId: "g1",
    guild: { name: "Guild" },
    user: { id: "u1" },
    memberPermissions: {
      has: vi.fn((flag: bigint) => (flag === PermissionFlagsBits.ManageGuild ? (o.manageGuild ?? false) : false)),
    },
    options: {
      getSubcommand: () => o.sub,
      getUser: vi.fn(() => target),
      getString: vi.fn(() => o.perms),
    },
    editReply,
  } as unknown as ChatInputCommandInteraction;
  const write = vi.fn(async () => {
    if (o.writeError) throw o.writeError;
    return {};
  });
  const guildAdmin = {
    hasPermission: vi.fn(async () => o.hasManagersScope ?? true),
    hasAnyPermission: vi.fn(async () => true),
    getPermissions: vi.fn(async () => o.callerPerms ?? ["managers"]),
    addAdmin: o.sub === "managers-add" ? write : vi.fn(),
    updatePermissions: o.sub === "managers-update" ? write : vi.fn(),
  };
  const ctx = {
    logger: { error: vi.fn() },
    services: {
      guild: { ensureGuild: vi.fn(async () => undefined) },
      guildAdmin,
    },
  } as unknown as BotContext;
  const reply = () => {
    expect(editReply).toHaveBeenCalledTimes(1);
    const embed = (editReply.mock.calls[0]![0] as { embeds: { data: { description: string; color: number } }[] }).embeds[0]!;
    return embed.data;
  };
  return { interaction, ctx, guildAdmin, write, editReply, reply };
}

const SUBS = [
  { sub: "managers-add" as const, success: (p: string) => `Added <@t1> as a manager with permissions: \`${p}\`` },
  { sub: "managers-update" as const, success: (p: string) => `Updated <@t1> permissions to: \`${p}\`` },
];

describe.each(SUBS)("/admin $sub", ({ sub, success }) => {
  // Only managers-add stores who did it
  const adder = sub === "managers-add" ? ["u1"] : [];

  it("reports invalid scopes before any grant check", async () => {
    const s = setup({ sub, perms: "xp,bogus", callerPerms: ["managers"] });
    await command.execute(s.interaction, s.ctx);
    expect(s.reply().description).toBe(`Invalid permissions: \`bogus\`\n${VALID}`);
    expect(s.reply().color).toBe(0xff0000);
    expect(s.guildAdmin.getPermissions).not.toHaveBeenCalled();
    expect(s.write).not.toHaveBeenCalled();
  });

  it("reports invalid scopes even when the caller also lacks other scopes", async () => {
    const s = setup({ sub, perms: "logging,nope,*,Zzz", callerPerms: ["managers"] });
    await command.execute(s.interaction, s.ctx);
    expect(s.reply().description).toBe(`Invalid permissions: \`nope, zzz\`\n${VALID}`);
    expect(s.guildAdmin.getPermissions).not.toHaveBeenCalled();
  });

  it("treats an empty permissions string as one invalid empty scope", async () => {
    const s = setup({ sub, perms: "" });
    await command.execute(s.interaction, s.ctx);
    expect(s.reply().description).toBe(`Invalid permissions: \`\`\n${VALID}`);
  });

  it("does not drop empty items between commas", async () => {
    const s = setup({ sub, perms: "xp,,managers", callerPerms: ["managers", "xp"] });
    await command.execute(s.interaction, s.ctx);
    expect(s.reply().description).toBe(`Invalid permissions: \`\`\n${VALID}`);
  });

  it("refuses * from a caller without * or Manage Server", async () => {
    const s = setup({ sub, perms: "*", callerPerms: ["managers", "xp"] });
    await command.execute(s.interaction, s.ctx);
    expect(s.reply().description).toBe("You can only grant permissions you have. Missing: *");
    expect(s.guildAdmin.getPermissions).toHaveBeenCalledWith("g1", "u1");
    expect(s.write).not.toHaveBeenCalled();
  });

  it("reports only * when * and an unheld scope are both requested", async () => {
    const s = setup({ sub, perms: "*,logging", callerPerms: ["managers"] });
    await command.execute(s.interaction, s.ctx);
    expect(s.reply().description).toBe("You can only grant permissions you have. Missing: *");
  });

  it("lists unheld scopes in request order", async () => {
    const s = setup({ sub, perms: "xp,logging", callerPerms: ["managers", "xp"] });
    await command.execute(s.interaction, s.ctx);
    expect(s.reply().description).toBe("You can only grant permissions you have. Missing: logging");
    expect(s.write).not.toHaveBeenCalled();
  });

  it("lists several unheld scopes joined by comma, duplicates kept", async () => {
    const s = setup({ sub, perms: "welcome,xp,logging,welcome", callerPerms: ["managers", "xp"] });
    await command.execute(s.interaction, s.ctx);
    expect(s.reply().description).toBe("You can only grant permissions you have. Missing: welcome, logging, welcome");
  });

  it("lets a * holder grant * and anything else", async () => {
    const s = setup({ sub, perms: "*,logging", callerPerms: ["*"] });
    await command.execute(s.interaction, s.ctx);
    expect(s.write).toHaveBeenCalledWith("g1", "t1", ["*", "logging"], ...adder);
    expect(s.reply().description).toBe(success("*, logging"));
    expect(s.reply().color).toBe(0x43b581);
  });

  it("lets a Manage Server caller grant * without reading their grants", async () => {
    const s = setup({ sub, perms: "*", manageGuild: true });
    await command.execute(s.interaction, s.ctx);
    expect(s.guildAdmin.getPermissions).not.toHaveBeenCalled();
    expect(s.guildAdmin.hasPermission).not.toHaveBeenCalled();
    expect(s.write).toHaveBeenCalledWith("g1", "t1", ["*"], ...adder);
    expect(s.reply().description).toBe(success("*"));
  });

  it("lets a caller grant scopes they hold, trimmed and lowercased, duplicates kept", async () => {
    const s = setup({ sub, perms: " XP , Managers ,xp", callerPerms: ["managers", "xp"] });
    await command.execute(s.interaction, s.ctx);
    expect(s.write).toHaveBeenCalledWith("g1", "t1", ["xp", "managers", "xp"], ...adder);
    expect(s.reply().description).toBe(success("xp, managers, xp"));
  });

  it("shows an AppError from the service", async () => {
    const s = setup({
      sub,
      perms: "xp",
      callerPerms: ["managers", "xp"],
      writeError: new AppError(ErrorCode.ADMIN_NOT_FOUND, "That user is not a guild manager."),
    });
    await command.execute(s.interaction, s.ctx);
    expect(s.reply().description).toBe("That user is not a guild manager.");
    expect(s.ctx.logger.error).not.toHaveBeenCalled();
  });

  it("rethrows any other error to the loader", async () => {
    const boom = new Error("db down");
    const s = setup({ sub, perms: "xp", callerPerms: ["managers", "xp"], writeError: boom });
    await expect(command.execute(s.interaction, s.ctx)).rejects.toBe(boom);
    expect(s.editReply).not.toHaveBeenCalled();
  });

  it("refuses a caller without Manage Server or the managers scope before parsing", async () => {
    const s = setup({ sub, perms: "bogus", hasManagersScope: false });
    await command.execute(s.interaction, s.ctx);
    expect(s.reply().description).toBe("You don't have permission to manage guild managers.");
    expect(s.guildAdmin.hasPermission).toHaveBeenCalledWith("g1", "u1", "managers");
    expect(s.guildAdmin.getPermissions).not.toHaveBeenCalled();
    expect(s.write).not.toHaveBeenCalled();
  });
});

/** A caller with Manage Server running a subcommand without a permissions option, over the services it needs. */
function setupOther(sub: string, services: { guild?: object; guildAdmin?: object }, more: { manageGuild?: boolean; guild?: object | null } = {}) {
  const editReply = vi.fn(async (_arg: unknown) => undefined);
  const interaction = {
    guildId: "g1",
    guild: more.guild === undefined ? { name: "Guild" } : more.guild,
    user: { id: "u1" },
    memberPermissions: { has: () => more.manageGuild ?? true },
    options: { getSubcommand: () => sub, getUser: () => ({ id: "t1", toString: () => "<@t1>" }) },
    editReply,
  } as unknown as ChatInputCommandInteraction;
  const ctx = {
    logger: { error: vi.fn() },
    config: { WEBAPP_URL: "https://example.com" },
    scheduler: { reload: vi.fn(async () => undefined), activeJobCount: 4 },
    honeypotWarning: { sync: vi.fn(async () => undefined) },
    services: {
      guild: { ensureGuild: vi.fn(async () => undefined), ...services.guild },
      guildAdmin: { hasPermission: vi.fn(async () => false), hasAnyPermission: vi.fn(async () => false), ...services.guildAdmin },
    },
  };
  const run = async () => {
    await command.execute(interaction, ctx as unknown as BotContext);
    expect(editReply).toHaveBeenCalledTimes(1);
    return (editReply.mock.calls[0]![0] as { embeds: { data: { description: string } }[] }).embeds[0]!.data.description;
  };
  return { ctx, run };
}

describe("/admin view-settings", () => {
  const SETTINGS = {
    verificationRoleId: "r1", isVerificationSyncEnabled: true, isBanSyncEnabled: false, isWelcomeEnabled: true, welcomeChannelId: "c1",
    isDmWelcomeEnabled: false, isLoggingEnabled: true, logChannelId: "c2", logEvents: ["ban", "kick"], isIntroGateEnabled: true, introChannelId: "c3",
    introRoleId: "r2", modNotesChannelId: "c4", isHoneypotEnabled: true, honeypotChannelId: "c5", honeypotAction: "ban", honeypotWarningChannelId: "c5",
    honeypotWarningMessageId: "m1", isRepeatSpamEnabled: true, repeatSpamChannelCount: 3, repeatSpamMatchMode: "similar", isSuggestionsEnabled: true,
    isAskEnabled: false, isXpEnabled: true, xpMin: 15, xpMax: 25, xpCooldownSeconds: 60,
  };

  it("lists every setting", async () => {
    const { run } = setupOther("view-settings", { guild: { getSettings: async () => SETTINGS } });
    expect((await run()).split("\n")).toEqual([
      "**Verification Role:** <@&r1>",
      "**Verification Sync:** Enabled",
      "**Ban Sync:** Disabled",
      "**Welcome:** Enabled in <#c1>",
      "**DM Welcome:** Disabled",
      "**Logging:** Enabled in <#c2>",
      "**Log Events:** ban, kick",
      "**Intro Gate:** Enabled in <#c3>",
      "**Intro Role:** <@&r2>",
      "**Mod Notes:** <#c4>",
      "**Honeypot:** Enabled in <#c5> (Ban, warning posted)",
      "**Repeated messages:** Enabled (kick after 3 channels, Too similar)",
      "**Suggestions:** Enabled",
      "**AI Ask:** Disabled",
      "**XP:** Enabled (15–25 XP, 60s cooldown)",
      "",
      "*Use the [web dashboard](https://example.com) to edit settings.*",
    ]);
  });

  it("shows what is off or not set", async () => {
    const off = Object.fromEntries(Object.entries(SETTINGS).map(([k, v]) => [k, typeof v === "boolean" ? !v : k.endsWith("Id") ? null : v]));
    const { run } = setupOther("view-settings", { guild: { getSettings: async () => ({ ...off, logEvents: [], honeypotAction: "kick" }) } });
    const text = await run();
    for (const line of ["**Verification Role:** Not set", "**Welcome:** Disabled ", "**Log Events:** None", "**Mod Notes:** Not set", "**Honeypot:** Disabled  (Kick, warning not posted)"]) {
      expect(text.split("\n")).toContain(line);
    }
  });

  it("says when the server has no settings", async () => {
    expect(await setupOther("view-settings", { guild: { getSettings: async () => null } }).run()).toBe("No settings found.");
  });
});

describe("/admin reload", () => {
  it("reloads the settings, the schedules and the honeypot warning, in that order", async () => {
    const hydrateAll = vi.fn(async () => undefined);
    const { ctx, run } = setupOther("reload", { guild: { hydrateAll } });
    expect(await run()).toBe("Settings and schedules reloaded! 4 active schedule(s).");
    expect(ctx.honeypotWarning.sync).toHaveBeenCalledWith("g1", { resetBudget: true });
    const order = [hydrateAll, ctx.scheduler.reload, ctx.honeypotWarning.sync].map((f) => f.mock.invocationCallOrder[0]!);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("logs a failure and says so", async () => {
    const err = new Error("db down");
    const { ctx, run } = setupOther("reload", { guild: { hydrateAll: async () => { throw err; } } });
    expect(await run()).toBe("Failed to reload. Check logs.");
    expect(ctx.logger.error).toHaveBeenCalledWith({ err }, "Failed to reload");
  });
});

describe("/admin managers-remove", () => {
  it("removes the manager", async () => {
    const removeAdmin = vi.fn(async () => undefined);
    expect(await setupOther("managers-remove", { guildAdmin: { removeAdmin } }).run()).toBe("Removed <@t1> as a manager.");
    expect(removeAdmin).toHaveBeenCalledWith("g1", "t1");
  });

  it("shows an AppError, and rethrows any other error", async () => {
    const failing = (err: Error) => setupOther("managers-remove", { guildAdmin: { removeAdmin: async () => { throw err; } } }).run();
    expect(await failing(new AppError(ErrorCode.ADMIN_NOT_FOUND, "That user is not a guild manager."))).toBe("That user is not a guild manager.");
    const boom = new Error("db down");
    await expect(failing(boom)).rejects.toBe(boom);
  });
});

describe("/admin managers-list", () => {
  const listAdmins = async () => [{ discordId: "a", permissions: ["xp", "welcome"], addedBy: "b" }, { discordId: "b", permissions: ["*"], addedBy: "a" }];

  it("names each manager and who added them, looking each person up once", async () => {
    const fetch = vi.fn(async (_options: unknown) => new Map([["a", { displayName: "Ana" }]]));
    expect(await setupOther("managers-list", { guildAdmin: { listAdmins } }, { guild: { name: "Guild", members: { fetch } } }).run()).toBe(
      "**Guild Managers**\n\n<@a> (Ana) — `xp, welcome` (added by <@b>)\n<@b> — `*` (added by <@a> (Ana))",
    );
    expect(fetch.mock.calls).toEqual([[{ user: ["a", "b"] }]]);
  });

  it("says when there are none, or the server isn't cached", async () => {
    expect(await setupOther("managers-list", { guildAdmin: { listAdmins: async () => [] } }).run()).toBe("No custom guild managers configured.");
    expect(await setupOther("managers-list", { guildAdmin: { listAdmins } }, { guild: null }).run()).toBe("Guild not available.");
  });
});

describe("/admin without Manage Server", () => {
  it.each(["view-settings", "reload"])("%s needs any manager scope", async (sub) => {
    const { ctx, run } = setupOther(sub, {}, { manageGuild: false });
    expect(await run()).toBe("You don't have permission.");
    expect(ctx.services.guildAdmin.hasAnyPermission).toHaveBeenCalledWith("g1", "u1");
  });

  it.each(["managers-list", "managers-remove"])("%s needs the managers scope", async (sub) => {
    const { ctx, run } = setupOther(sub, {}, { manageGuild: false });
    expect(await run()).toBe("You don't have permission to manage guild managers.");
    expect(ctx.services.guildAdmin.hasPermission).toHaveBeenCalledWith("g1", "u1", "managers");
  });
});
