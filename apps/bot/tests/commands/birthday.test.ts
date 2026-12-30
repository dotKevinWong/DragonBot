import { describe, expect, it, vi } from "vitest";
import type { ChatInputCommandInteraction } from "discord.js";
import command from "../../src/commands/birthday.js";
import type { BotContext } from "../../src/types/context.js";

describe("/birthday set", () => {
  it("stores the date and logs only that one was set", async () => {
    const log = { info: vi.fn(), error: vi.fn() };
    const setBirthday = vi.fn(async () => undefined);
    const numbers: Record<string, number> = { month: 4, day: 12, year: 2005 };
    const interaction = {
      user: { id: "u1" },
      options: { getSubcommand: () => "set", getInteger: (name: string) => numbers[name] },
      editReply: vi.fn(async () => undefined),
    } as unknown as ChatInputCommandInteraction;
    const ctx = {
      logger: { child: () => log },
      services: { birthday: { setBirthday, formatBirthday: () => "April 12, 2005" } },
    } as unknown as BotContext;

    await command.execute(interaction, ctx);

    expect(setBirthday).toHaveBeenCalledWith("u1", 4, 12, 2005);
    expect(log.info.mock.calls).toEqual([["Birthday set"]]);
  });
});

describe("/birthday options", () => {
  it("offers the twelve months by name, numbered from 1", () => {
    const set = command.data.toJSON().options![0] as unknown as { options: { name: string; choices?: unknown[] }[] };
    expect(set.options.find((o) => o.name === "month")!.choices).toEqual([
      { name: "January", value: 1 }, { name: "February", value: 2 }, { name: "March", value: 3 }, { name: "April", value: 4 },
      { name: "May", value: 5 }, { name: "June", value: 6 }, { name: "July", value: 7 }, { name: "August", value: 8 },
      { name: "September", value: 9 }, { name: "October", value: 10 }, { name: "November", value: 11 }, { name: "December", value: 12 },
    ]);
  });
});
