import { describe, expect, it } from "vitest";
import { escapeText, quoteStart } from "../../src/utils/markdown.js";

describe("escapeText", () => {
  it("shows every formatting character as it was typed", () => {
    expect(escapeText("**bold** _it_ ~~no~~ `code` ||spoiler|| # x")).toBe(
      "\\*\\*bold\\*\\* \\_it\\_ \\~\\~no\\~\\~ \\`code\\` \\|\\|spoiler\\|\\| \\# x",
    );
    expect(escapeText("[text](https://example.com/a_b)")).toBe("\\[text\\]\\(https://example.com/a_b)");
    expect(escapeText("\\*")).toBe("\\\\\\*");
    expect(escapeText("- item")).toBe("\\- item");
    expect(escapeText("1. item")).toBe("1\\. item");
  });

  it("leaves nothing that Discord reads as a mention, a custom emoji or a time, also right after a link", () => {
    for (const text of ["<@123>", "<@&123>", "<#123>", "<:a:123>", "<t:1:R>", "https://example.com<@123>"]) {
      expect(escapeText(text)).not.toMatch(/<[@#:at]/);
    }
  });

  it("keeps a link working", () => {
    expect(escapeText("see https://example.com/a_b-c now")).toBe("see https://example.com/a_b-c now");
  });
});

describe("quoteStart", () => {
  it("puts a text of several lines on one quoted line", () => {
    expect(quoteStart("one\n\n# two\n```three", 100)).toBe("> one \\# two \\`\\`\\`three");
  });

  it("cuts a long text", () => {
    expect(quoteStart("x".repeat(300), 200)).toBe(`> ${"x".repeat(199)}…`);
  });
});
