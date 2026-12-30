import { readdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import path from "node:path";
import {
  Collection,
  MessageFlags,
  REST,
  Routes,
  type Client,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type MessageContextMenuCommandInteraction,
  type ModalSubmitInteraction,
} from "discord.js";
import type { BotEvent, LoadedCommand } from "./types/commands.js";
import type { BotContext } from "./types/context.js";
import type { Logger } from "pino";

export async function loadCommands(
  commandsDir: string,
  logger: Logger,
): Promise<Collection<string, LoadedCommand>> {
  const commands = new Collection<string, LoadedCommand>();
  const files = await readdir(commandsDir);

  for (const file of files) {
    if (!file.endsWith(".ts") && !file.endsWith(".js")) continue;

    const filePath = path.join(commandsDir, file);
    const mod = (await import(pathToFileURL(filePath).href)) as { default: LoadedCommand };
    const command = mod.default;

    if (!command?.data?.name) {
      logger.warn({ file }, "Skipping command file — no valid export");
      continue;
    }

    commands.set(command.data.name, command);
    logger.info({ command: command.data.name }, "Loaded command");
  }

  return commands;
}

export async function registerCommands(
  commands: Collection<string, LoadedCommand>,
  clientId: string,
  token: string,
  logger: Logger,
): Promise<void> {
  const rest = new REST({ version: "10" }).setToken(token);
  const body = commands.map((cmd) => cmd.data.toJSON());

  await rest.put(Routes.applicationCommands(clientId), { body });
  logger.info({ count: body.length }, "Registered commands globally");
}

/** An event file as the loader sees it: any event, with whatever arguments discord.js gives that one. */
type LoadedEvent = Pick<BotEvent, "name" | "once"> & { execute: (...args: unknown[]) => Promise<void> };

export async function loadEvents(
  eventsDir: string,
  client: Client,
  ctx: BotContext,
  logger: Logger,
): Promise<void> {
  const files = await readdir(eventsDir);

  for (const file of files) {
    if (!file.endsWith(".ts") && !file.endsWith(".js")) continue;

    const filePath = path.join(eventsDir, file);
    const mod = (await import(pathToFileURL(filePath).href)) as { default: LoadedEvent };
    const event = mod.default;

    if (!event?.name) {
      logger.warn({ file }, "Skipping event file — no valid export");
      continue;
    }

    const safeHandler = (...args: unknown[]) => {
      Promise.resolve(event.execute(...args, ctx)).catch((err) => {
        logger.error({ err, event: event.name }, "Unhandled error in event handler");
      });
    };

    if (event.once) {
      client.once(event.name, safeHandler);
    } else {
      client.on(event.name, safeHandler);
    }

    logger.info({ event: event.name, once: event.once ?? false }, "Loaded event");
  }
}

/** Tells the user, and only them, that it didn't work. Never throws. */
async function replyFailure(
  interaction:
    | ButtonInteraction
    | ChatInputCommandInteraction
    | MessageContextMenuCommandInteraction
    | ModalSubmitInteraction,
): Promise<void> {
  const reply = {
    content: "Something went wrong. Please try again later.",
    flags: MessageFlags.Ephemeral as number,
  };
  if (interaction.replied || interaction.deferred) {
    await interaction.followUp(reply).catch(() => {});
  } else {
    await interaction.reply(reply).catch(() => {});
  }
}

export function bindInteractionHandler(
  client: Client,
  commands: Collection<string, LoadedCommand>,
  ctx: BotContext,
): void {
  client.on("interactionCreate", async (interaction) => {
    if (interaction.isChatInputCommand()) {
      const command = commands.get(interaction.commandName);
      if (!command || !("execute" in command)) return;

      const log = ctx.logger.child({
        command: interaction.commandName,
        guildId: interaction.guildId,
        userId: interaction.user.id,
      });

      try {
        // Auto-defer to prevent Discord's 3-second timeout on slow DB/API calls
        if (!command.skipDefer) {
          await interaction.deferReply(command.ephemeral ? { flags: MessageFlags.Ephemeral } : {});
        }
        await command.execute(interaction as ChatInputCommandInteraction, ctx);
      } catch (err) {
        log.error({ err }, "Unhandled error in command");
        await replyFailure(interaction);
      }
    } else if (interaction.isMessageContextMenuCommand()) {
      const command = commands.get(interaction.commandName);
      if (!command || !("openMenu" in command)) return;

      try {
        await command.openMenu(interaction, ctx);
      } catch (err) {
        // Without the user or the message: a menu command can be a report about someone
        ctx.logger.error({ err, command: command.data.name, guildId: interaction.guildId }, "Unhandled error in menu command");
        await replyFailure(interaction);
      }
    } else if (interaction.isModalSubmit() || interaction.isButton()) {
      // Their IDs are formatted as "commandName:action"
      const command = commands.get(interaction.customId.split(":")[0] ?? "");
      if (!command) return;

      try {
        if (interaction.isModalSubmit()) await command.modal?.(interaction, ctx);
        else await command.button?.(interaction, ctx);
      } catch (err) {
        ctx.logger.error({ err, command: command.data.name, guildId: interaction.guildId }, "Unhandled error in modal or button");
        await replyFailure(interaction);
      }
    }
  });
}
