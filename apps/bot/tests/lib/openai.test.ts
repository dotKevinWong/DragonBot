import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatInputCommandInteraction, EmbedBuilder } from "discord.js";
import type { Logger } from "pino";
import ask from "../../src/commands/ask.js";
import { AIService, ASK_LIMITS, QUESTION_MAX } from "../../src/lib/openai.js";
import type { BotContext } from "../../src/types/context.js";
import { ErrorCode } from "../../src/types/errors.js";

const ASKER = { userId: "u1", guildId: "g1" };
const USAGE = { output_tokens: 1024, output_tokens_details: { reasoning_tokens: 1000 } };

function setup(response: object) {
  const logger = { info: vi.fn(), warn: vi.fn() };
  const ai = new AIService("sk-test", "gpt-5-mini", logger as unknown as Logger);
  const create = vi.fn(async (_request: object) => response);
  (ai as unknown as { client: object }).client = { responses: { create } };
  return { ai, logger, create };
}

describe("AIService.ask", () => {
  it("logs every answer's status and token use, so cut ones can be counted against the rest", async () => {
    const { ai, logger } = setup({ status: "completed", incomplete_details: null, output_text: "42", usage: { output_tokens: 90, output_tokens_details: { reasoning_tokens: 64 } } });
    expect(await ai.ask("secret question", "secret prompt", ASKER)).toBe("42");
    expect(logger.info).toHaveBeenCalledWith(
      { status: "completed", reason: undefined, hasText: true, outputTokens: 90, reasoningTokens: 64 },
      "AI answer",
    );
    expect(logger.warn).not.toHaveBeenCalled();
    expect(JSON.stringify(logger.info.mock.calls)).not.toContain("secret");
  });

  it("warns when an answer is cut short, with the reason and whether any text was left", async () => {
    const { ai, logger } = setup({ status: "incomplete", incomplete_details: { reason: "max_output_tokens" }, output_text: "", usage: USAGE });
    expect(await ai.ask("q", null, ASKER)).toBe("I couldn't generate a response.");
    expect(logger.warn).toHaveBeenCalledWith(
      { status: "incomplete", reason: "max_output_tokens", hasText: false, outputTokens: 1024, reasoningTokens: 1000 },
      "AI answer cut short",
    );
    expect(logger.info).not.toHaveBeenCalled();
  });

  it("asks with the same model, limit and tools as before", async () => {
    const { ai, create } = setup({ status: "completed", output_text: "a" });
    await ai.ask("q", null, ASKER);
    expect(create.mock.calls[0]![0]).toMatchObject({ model: "gpt-5-mini", max_output_tokens: 1024, tools: [{ type: "web_search_preview" }] });
    expect(create.mock.calls[0]![0]).not.toHaveProperty("reasoning");
  });
});

describe("AIService.ask limits", () => {
  const ANSWER = { status: "completed", output_text: "a" };
  const MINUTE = 60_000;
  const refusal = (text: string) => ({ code: ErrorCode.RATE_LIMITED, message: expect.stringContaining(text) });

  afterEach(() => void vi.useRealTimers());

  /** Asks `times` questions as `asker`, waiting out the per-minute limit between them. */
  async function askSlowly(ai: AIService, times: number, asker: { userId: string; guildId: string }) {
    for (let i = 0; i < times; i++) {
      await ai.ask("q", null, asker);
      vi.advanceTimersByTime(MINUTE);
    }
  }

  it("stops a user after a few questions a minute, in every server", async () => {
    vi.useFakeTimers({ now: 0 });
    const { ai, create } = setup(ANSWER);
    for (let i = 0; i < ASK_LIMITS.userPerMinute; i++) await ai.ask("q", null, ASKER);
    await expect(ai.ask("q", null, { userId: "u1", guildId: "g2" })).rejects.toMatchObject(refusal("You've asked a lot. You can ask again <t:60:R>."));
    expect(create).toHaveBeenCalledTimes(ASK_LIMITS.userPerMinute);
    await ai.ask("q", null, { userId: "u2", guildId: "g1" });
    vi.advanceTimersByTime(MINUTE);
    await ai.ask("q", null, ASKER);
  });

  it("stops a user at the daily limit until a day after the first question", async () => {
    vi.useFakeTimers({ now: 0 });
    const { ai } = setup(ANSWER);
    await askSlowly(ai, ASK_LIMITS.userPerDay, ASKER);
    await expect(ai.ask("q", null, ASKER)).rejects.toMatchObject(refusal("<t:86400:R>"));
    vi.setSystemTime(24 * 60 * MINUTE);
    await ai.ask("q", null, ASKER);
  });

  it("stops a server at its daily limit, and no other server", async () => {
    vi.useFakeTimers({ now: 0 });
    const { ai } = setup(ANSWER);
    for (let i = 0; i < ASK_LIMITS.serverPerDay; i++) await ai.ask("q", null, { userId: `user${i}`, guildId: "g1" });
    await expect(ai.ask("q", null, ASKER)).rejects.toMatchObject(refusal("This server has used its questions for now. You can ask again <t:86400:R>."));
    await ai.ask("q", null, { userId: "u1", guildId: "g2" });
  });

  it("counts a question that got no answer only toward the minute", async () => {
    vi.useFakeTimers({ now: 0 });
    const { ai, create } = setup(ANSWER);
    for (let i = 0; i < ASK_LIMITS.userPerDay; i++) {
      create.mockRejectedValueOnce(new Error("OpenAI is down"));
      await expect(ai.ask("q", null, ASKER)).rejects.toThrow("OpenAI is down");
      vi.advanceTimersByTime(MINUTE);
    }
    await askSlowly(ai, ASK_LIMITS.userPerDay, ASKER);
    await expect(ai.ask("q", null, ASKER)).rejects.toMatchObject(refusal("You've asked a lot."));
  });

  it("refuses a question over the length limit without asking or counting it", async () => {
    const { ai, create } = setup(ANSWER);
    for (let i = 0; i <= ASK_LIMITS.userPerMinute; i++) {
      await expect(ai.ask("x".repeat(QUESTION_MAX + 1), null, ASKER)).rejects.toMatchObject({ code: ErrorCode.VALIDATION_ERROR });
    }
    await ai.ask("x".repeat(QUESTION_MAX), null, ASKER);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("/ask has the same length limit, and shows why a question was refused", async () => {
    expect((ask.data.toJSON().options![0] as { max_length?: number }).max_length).toBe(QUESTION_MAX);
    const { ai } = setup(ANSWER);
    const logger = { error: vi.fn() };
    const ctx = { ai, logger, services: { guild: { getSettings: async () => null }, user: { isVerified: async () => true } } } as unknown as BotContext;
    const editReply = vi.fn(async (_reply: { embeds: EmbedBuilder[] }) => undefined);
    const interaction = { guildId: "g1", user: { id: "u1" }, options: { getString: () => "q" }, editReply } as unknown as ChatInputCommandInteraction;
    for (let i = 0; i <= ASK_LIMITS.userPerMinute; i++) await ask.execute(interaction, ctx);
    const texts = editReply.mock.calls.map(([reply]) => reply.embeds[0]!.toJSON().description);
    expect(texts.slice(0, -1)).toEqual(Array(ASK_LIMITS.userPerMinute).fill("a"));
    expect(texts.at(-1)).toMatch(/^You've asked a lot\. You can ask again <t:\d+:R>\.$/);
    expect(logger.error).not.toHaveBeenCalled();
  });
});
