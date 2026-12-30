import { describe, it, expect } from "vitest";
import { successEmbed, errorEmbed, infoEmbed, truncate } from "../../src/utils/embeds.js";

describe("truncate", () => {
  it("keeps a text that fits, and marks a cut one", () => {
    expect(truncate("abcd", 4)).toBe("abcd");
    expect(truncate("abcde", 4)).toBe("abc…");
  });

  it("doesn't leave half an emoji", () => {
    expect(truncate("ab🐉de", 4)).toBe("ab…");
    expect(truncate("a🐉de", 4)).toBe("a🐉…");
  });
});

describe("embeds", () => {
  it("keeps the colours and descriptions", () => {
    expect(successEmbed("ok").toJSON()).toEqual({ color: 0x43b581, description: "ok" });
    expect(errorEmbed("bad").toJSON()).toEqual({ color: 0xff0000, description: "bad" });
    expect(infoEmbed("fyi").toJSON()).toEqual({ color: 0xffcc00, description: "fyi" });
  });
});
