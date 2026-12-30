import OpenAI from "openai";
import type { Logger } from "pino";
import { AppError, ErrorCode } from "../types/errors.js";
import { UsageLimiter } from "../utils/cooldown.js";

/** The longest question, in characters. */
export const QUESTION_MAX = 1000;

/** How many questions are answered. The user's limits count in all servers together. A day is 24 hours from the first question. */
export const ASK_LIMITS = { userPerMinute: 3, userPerDay: 20, serverPerDay: 200 } as const;

const DAY_SECONDS = 24 * 60 * 60;

export interface Asker {
  userId: string;
  guildId: string;
}

export class AIService {
  private client: OpenAI;
  private model: string;
  private readonly userMinute = new UsageLimiter(ASK_LIMITS.userPerMinute, 60);
  private readonly userDay = new UsageLimiter(ASK_LIMITS.userPerDay, DAY_SECONDS);
  private readonly serverDay = new UsageLimiter(ASK_LIMITS.serverPerDay, DAY_SECONDS);

  constructor(
    apiKey: string,
    model: string,
    private logger: Logger,
  ) {
    this.client = new OpenAI({ apiKey });
    this.model = model;
  }

  /** Answers a question. Throws an AppError when it is too long or a limit is reached. */
  async ask(question: string, systemPrompt: string | null | undefined, asker: Asker): Promise<string> {
    // Counted as Discord counts: an emoji can be one character there and two in JavaScript
    if ([...question].length > QUESTION_MAX) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, `A question can have up to ${QUESTION_MAX} characters.`);
    }
    this.useQuestion(asker);
    try {
      return await this.answer(question, systemPrompt);
    } catch (err) {
      // No answer came, so only the minute still counts
      this.userDay.undo(asker.userId);
      this.serverDay.undo(asker.guildId);
      throw err;
    }
  }

  /** Counts one question, or throws when the user or the server has reached a limit. */
  private useQuestion({ userId, guildId }: Asker): void {
    const userBlockedUntil = Math.max(this.userMinute.blockedUntil(userId) ?? 0, this.userDay.blockedUntil(userId) ?? 0);
    const serverBlockedUntil = this.serverDay.blockedUntil(guildId) ?? 0;
    const blockedUntil = Math.max(userBlockedUntil, serverBlockedUntil);
    if (blockedUntil > 0) {
      const reason = serverBlockedUntil > userBlockedUntil ? "This server has used its questions for now." : "You've asked a lot.";
      throw new AppError(ErrorCode.RATE_LIMITED, `${reason} You can ask again <t:${Math.ceil(blockedUntil / 1000)}:R>.`);
    }
    this.userMinute.record(userId);
    this.userDay.record(userId);
    this.serverDay.record(guildId);
  }

  private async answer(question: string, systemPrompt: string | null | undefined): Promise<string> {
    const safetyPrefix = "You are a helpful assistant for Drexel University that uses the responses on a Discord server. Keep responses concise (in a paragraph or a few sentences";

    const instructions = systemPrompt
      ? `${safetyPrefix}\n\n${systemPrompt}`
      : `${safetyPrefix}\n\nAnswer questions clearly and concisely.`;

    const response = await this.client.responses.create({
      model: this.model,
      instructions,
      input: question,
      tools: [{ type: "web_search_preview" }],
      max_output_tokens: 1024,
    });

    // Never the question or the answer. Reasoning counts toward max_output_tokens, so it can leave no room for text
    const isCutShort = response.status === "incomplete";
    this.logger[isCutShort ? "warn" : "info"](
      {
        status: response.status,
        reason: response.incomplete_details?.reason,
        hasText: Boolean(response.output_text),
        outputTokens: response.usage?.output_tokens,
        reasoningTokens: response.usage?.output_tokens_details?.reasoning_tokens,
      },
      isCutShort ? "AI answer cut short" : "AI answer",
    );

    return response.output_text || "I couldn't generate a response.";
  }
}
