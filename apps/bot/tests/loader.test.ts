import { Collection, MessageFlags, type Client } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import { bindInteractionHandler } from "../src/loader.js";
import type { LoadedCommand } from "../src/types/commands.js";
import type { BotContext } from "../src/types/context.js";

type Kind = "slash" | "menu" | "modal" | "button" | "other";
const FAILURE = { content: "Something went wrong. Please try again later.", flags: MessageFlags.Ephemeral };

/** Binds the handler for these commands. `send` delivers one interaction and waits until it is handled. */
function setup(commands: Record<string, Partial<Record<string, unknown>>>) {
  let handler: (interaction: unknown) => Promise<void> = async () => undefined;
  const client = { on: (_event: string, fn: typeof handler) => void (handler = fn) } as unknown as Client;
  const error = vi.fn();
  const logger = { error, child: vi.fn(() => ({ error })) };
  const ctx = { logger } as unknown as BotContext;
  const loaded = new Collection(Object.entries(commands).map(([name, c]) => [name, { data: { name }, ...c } as unknown as LoadedCommand]));
  bindInteractionHandler(client, loaded, ctx);

  const send = async (kind: Kind, fields: Record<string, unknown>) => {
    const calls: string[] = [];
    const answer = (name: string) => vi.fn(async () => void calls.push(name));
    const interaction = {
      isChatInputCommand: () => kind === "slash",
      isMessageContextMenuCommand: () => kind === "menu",
      isModalSubmit: () => kind === "modal",
      isButton: () => kind === "button",
      guildId: "g1",
      user: { id: "u1" },
      replied: false,
      deferred: false,
      deferReply: answer("deferReply"),
      reply: answer("reply"),
      followUp: answer("followUp"),
      ...fields,
    };
    await handler(interaction);
    return { interaction, calls };
  };
  return { ctx, error, logger, send };
}

describe("bindInteractionHandler", () => {
  it("defers a slash command before running it, unless the command says not to", async () => {
    const execute = vi.fn(async () => undefined);
    const { ctx, send } = setup({ a: { execute, ephemeral: true }, b: { execute, skipDefer: true } });

    const first = await send("slash", { commandName: "a" });
    expect(first.interaction.deferReply).toHaveBeenCalledWith({ flags: MessageFlags.Ephemeral });
    expect(execute).toHaveBeenLastCalledWith(first.interaction, ctx);
    const second = await send("slash", { commandName: "b" });
    expect(second.calls).toEqual([]);
    expect(execute).toHaveBeenCalledTimes(2);
  });

  it("runs a message menu command without deferring it, so that it can open a modal", async () => {
    const openMenu = vi.fn(async () => undefined);
    const { ctx, send } = setup({ "Do it": { openMenu } });
    const { interaction, calls } = await send("menu", { commandName: "Do it" });
    expect(openMenu).toHaveBeenCalledWith(interaction, ctx);
    expect(calls).toEqual([]);
  });

  it("routes modals and buttons by the command name in front of the first colon", async () => {
    const modal = vi.fn(async () => undefined);
    const button = vi.fn(async () => undefined);
    const other = { modal: vi.fn(), button: vi.fn() };
    const { ctx, send } = setup({ "Do it": { modal, button }, other });
    const submitted = await send("modal", { customId: "Do it:submit:1" });
    const pressed = await send("button", { customId: "Do it:claim:2" });
    expect(modal.mock.calls).toEqual([[submitted.interaction, ctx]]);
    expect(button.mock.calls).toEqual([[pressed.interaction, ctx]]);
    expect(other.modal).not.toHaveBeenCalled();
    expect(other.button).not.toHaveBeenCalled();
  });

  it("ignores what no command handles", async () => {
    const { error, send } = setup({ a: { execute: vi.fn() }, menu: { openMenu: vi.fn() } });
    for (const [kind, fields] of [
      ["slash", { commandName: "gone" }],
      ["slash", { commandName: "menu" }],
      ["menu", { commandName: "gone" }],
      ["menu", { commandName: "a" }],
      ["modal", { customId: "a:x" }],
      ["button", { customId: "a:x" }],
      ["button", { customId: "" }],
      ["other", {}],
    ] as [Kind, Record<string, unknown>][]) {
      expect((await send(kind, fields)).calls).toEqual([]);
    }
    expect(error).not.toHaveBeenCalled();
  });

  it.each([
    ["slash", { commandName: "a" }],
    ["menu", { commandName: "b" }],
    ["modal", { customId: "b:submit" }],
    ["button", { customId: "b:claim" }],
  ] as [Kind, Record<string, unknown>][])("answers a failed %s privately, and survives when that fails too", async (kind, fields) => {
    const fail = async () => {
      throw new Error("boom");
    };
    const { error, send } = setup({ a: { execute: fail, skipDefer: true }, b: { openMenu: fail, modal: fail, button: fail } });

    const fresh = await send(kind, fields);
    expect(fresh.interaction.reply).toHaveBeenCalledWith(FAILURE);
    const deferred = await send(kind, { ...fields, deferred: true });
    expect(deferred.interaction.followUp).toHaveBeenCalledWith(FAILURE);
    expect(deferred.interaction.reply).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledTimes(2);
    expect(error.mock.calls[0]![0]).toMatchObject({ err: new Error("boom") });

    await expect(send(kind, { ...fields, reply: fail })).resolves.toBeDefined();
  });

  it("doesn't log who used a menu, a modal or a button", async () => {
    const fail = async () => {
      throw new Error("boom");
    };
    const { error, logger, send } = setup({ b: { openMenu: fail, modal: fail, button: fail } });
    await send("menu", { commandName: "b" });
    await send("modal", { customId: "b:submit:m1" });
    await send("button", { customId: "b:claim:r1" });
    expect(logger.child).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledTimes(3);
    for (const [fields] of error.mock.calls) expect(fields).toEqual({ err: new Error("boom"), command: "b", guildId: "g1" });
  });
});
