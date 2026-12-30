import type {
  ButtonInteraction,
  ChatInputCommandInteraction,
  ClientEvents,
  ContextMenuCommandBuilder,
  MessageContextMenuCommandInteraction,
  ModalSubmitInteraction,
  SharedSlashCommand,
} from "discord.js";
import type { BotContext } from "./context.js";

/**
 * What a command can do besides starting. The loader finds the command by its customIds, "commandName:action…", and defers
 * neither of these.
 */
interface CommandParts {
  modal?(interaction: ModalSubmitInteraction, ctx: BotContext): Promise<void>;
  button?(interaction: ButtonInteraction, ctx: BotContext): Promise<void>;
}

export interface BotCommand extends CommandParts {
  data: SharedSlashCommand;
  /** If true, deferReply will use ephemeral: true (for commands that show sensitive info) */
  ephemeral?: boolean;
  /** If true, skip the global auto-defer (for commands that reply instantly without DB calls) */
  skipDefer?: boolean;
  execute(interaction: ChatInputCommandInteraction, ctx: BotContext): Promise<void>;
}

/** A command in a message's Apps menu. Never deferred, because a deferred command can't open a modal. */
export interface MessageMenuCommand extends CommandParts {
  data: ContextMenuCommandBuilder;
  openMenu(interaction: MessageContextMenuCommandInteraction, ctx: BotContext): Promise<void>;
}

/** What a file in commands/ exports. */
export type LoadedCommand = BotCommand | MessageMenuCommand;

/** A handler for a discord.js event: `execute` gets that event's own arguments, then the context. */
export interface BotEvent<E extends keyof ClientEvents = keyof ClientEvents> {
  name: E;
  once?: boolean;
  // A property, not a method: TypeScript compares a method's parameters less strictly
  execute: (...args: [...ClientEvents[E], BotContext]) => Promise<void>;
}
