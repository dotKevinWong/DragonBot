import { describe, expect, it, vi } from "vitest";
import type { ChatInputCommandInteraction, EmbedBuilder } from "discord.js";
import command from "../../src/commands/whois.js";
import type { UserRepository } from "../../src/repositories/user.repository.js";
import { UserService } from "../../src/services/user.service.js";
import type { BotContext } from "../../src/types/context.js";

const discordUser = (id: string) => ({ id, tag: `${id}#0001`, displayAvatarURL: () => `https://cdn.example/${id}.png`, send: vi.fn(async () => undefined) });

/** u1 runs /whois in server g1, for `target` or with no user picked. */
async function whois({ target, isMember = true, profile = { name: "Ana", isVerified: true } }: { target?: string; isMember?: boolean; profile?: object }) {
  const editReply = vi.fn(async (_reply: { embeds: EmbedBuilder[] }) => undefined);
  const picked = target === undefined ? null : discordUser(target);
  const interaction = {
    guildId: "g1",
    options: { getUser: () => picked, getMember: () => (picked && isMember ? { user: picked } : null) },
    user: discordUser("u1"),
    editReply,
  } as unknown as ChatInputCommandInteraction;
  const user = new UserService({ findByDiscordId: async () => profile } as unknown as UserRepository);
  const getProfile = vi.spyOn(user, "getProfile");
  const logger = { error: vi.fn() };
  await command.execute(interaction, { logger, services: { user } } as unknown as BotContext);
  expect(logger.error).not.toHaveBeenCalled();
  expect(editReply).toHaveBeenCalledTimes(1);
  return { embed: editReply.mock.calls[0]![0].embeds[0]!.toJSON(), getProfile, picked };
}

describe("/whois", () => {
  it("shows a stored profile with a description and clubs longer than a field", async () => {
    const { embed } = await whois({ profile: { name: "Ana", description: "d".repeat(2000), clubs: Array.from({ length: 20 }, () => "c".repeat(100)), isVerified: true } });
    const fields = embed.fields!;
    expect(fields.map((f) => [f.name, f.value.length])).toEqual([["Name", 3], ["Clubs", 1024], ["About", 1024]]);
    expect(fields[2]!.value.endsWith("d…")).toBe(true);
  });

  it("shows a member's profile without sending them a message", async () => {
    const { embed, getProfile, picked } = await whois({ target: "u2" });
    expect(getProfile).toHaveBeenCalledWith("u2");
    expect(embed.author!.name).toBe("u2#0001");
    expect(picked!.send).not.toHaveBeenCalled();
  });

  it("doesn't look up someone who isn't in the server", async () => {
    const { embed, getProfile } = await whois({ target: "u2", isMember: false });
    expect(embed.description).toBe("That user isn't in this server.");
    expect(getProfile).not.toHaveBeenCalled();
  });

  it("shows nothing of a hidden profile, not even to its owner, because everyone in the channel sees the reply", async () => {
    const profile = { name: "Ana", isVerified: true, isProfileDisabled: true };
    expect((await whois({ target: "u2", profile })).embed).toEqual({ color: 0xff0000, description: "This user's profile is hidden." });
    const own = { color: 0xff0000, description: "Your profile is hidden. You can see and change it on the dashboard: use `/login`." };
    expect((await whois({ profile })).embed).toEqual(own);
    expect((await whois({ target: "u1", profile })).embed).toEqual(own);
  });
});
