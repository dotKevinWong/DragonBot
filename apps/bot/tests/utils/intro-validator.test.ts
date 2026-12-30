import { describe, it, expect } from "vitest";
import { validateIntroduction, type IntroValidationOptions } from "../../src/utils/intro-validator.js";

const defaults: IntroValidationOptions = {
  minChars: 24,
  minWords: 5,
  minSubstantiveWords: 3,
  uniqueWordRatio: 50,
  maxRepeatedCharPct: 50,
};

function validate(content: string, overrides: Partial<IntroValidationOptions> = {}) {
  return validateIntroduction(content, { ...defaults, ...overrides });
}

describe("validateIntroduction", () => {
  describe("basic gates", () => {
    it("rejects messages below min chars", () => {
      const result = validate("hi there");
      expect(result.valid).toBe(false);
      expect(result.reason).toContain("characters");
    });

    it("rejects messages below min words", () => {
      const result = validate("superlongwordthatismorethan24chars", { minWords: 5 });
      expect(result.valid).toBe(false);
      expect(result.reason).toContain("words");
    });
  });

  describe("repeated character check", () => {
    it("rejects messages with excessive character repetition", () => {
      const result = validate("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa extra words here now", { maxRepeatedCharPct: 50 });
      expect(result.valid).toBe(false);
      expect(result.reason).toContain("repeated");
    });

    it("allows normal text", () => {
      const result = validate("Hi I'm Kevin studying computer science at Drexel and I like hiking", { maxRepeatedCharPct: 50 });
      expect(result.valid).toBe(true);
    });

    it("skips check when set to 0", () => {
      const result = validate("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa extra words here now", {
        maxRepeatedCharPct: 0,
        minSubstantiveWords: 0,
        uniqueWordRatio: 0,
      });
      expect(result.valid).toBe(true);
    });
  });

  describe("unique word ratio", () => {
    it("rejects messages with too many repeated words", () => {
      const result = validate("hi hi hi hi hi hi hi hi hi hi", {
        minChars: 1,
        minWords: 1,
        minSubstantiveWords: 0,
        uniqueWordRatio: 50,
      });
      expect(result.valid).toBe(false);
      expect(result.reason).toContain("repeated words");
    });

    it("allows messages with diverse words", () => {
      const result = validate("Hi I'm Kevin studying computer science at Drexel and I like hiking");
      expect(result.valid).toBe(true);
    });

    it("skips check when set to 0", () => {
      const result = validate("hi hi hi hi hi hi hi hi hi hi", {
        minChars: 1,
        minWords: 1,
        minSubstantiveWords: 0,
        uniqueWordRatio: 0,
      });
      expect(result.valid).toBe(true);
    });
  });

  describe("substantive word count", () => {
    it("rejects messages with only filler words", () => {
      const result = validate("hey everyone nice to meet you all here", {
        minChars: 1,
        minWords: 1,
        minSubstantiveWords: 3,
      });
      expect(result.valid).toBe(false);
      expect(result.reason).toContain("substantive");
    });

    it("rejects low-effort intros like 'hi im from florida'", () => {
      // "florida" is the only substantive word (>2 chars, not a stop word)
      const result = validate("hey everyone im from florida nice to meet you", {
        minChars: 1,
        minWords: 1,
        minSubstantiveWords: 3,
      });
      expect(result.valid).toBe(false);
    });

    it("accepts real introductions", () => {
      const result = validate(
        "Hi I'm Kevin, CS major from Philly, I like hiking and gaming",
      );
      expect(result.valid).toBe(true);
    });

    it("accepts intros with hobbies and details", () => {
      const result = validate(
        "Hello everyone I'm Sarah studying biology and I love photography and cooking",
      );
      expect(result.valid).toBe(true);
    });

    it("skips check when set to 0", () => {
      const result = validate("hey everyone nice to meet you all here", {
        minChars: 1,
        minWords: 1,
        minSubstantiveWords: 0,
      });
      expect(result.valid).toBe(true);
    });
  });

  describe("all checks disabled", () => {
    it.each(["hi", "a", ""])("accepts %j when every check is 0", (content) => {
      const off = { minChars: 0, minWords: 0, minSubstantiveWords: 0, uniqueWordRatio: 0, maxRepeatedCharPct: 0 };
      expect(validate(content, off).valid).toBe(true);
    });

    it("only applies basic gates when heuristics are all 0", () => {
      const result = validate("hey everyone nice to meet you all here", {
        minChars: 1,
        minWords: 1,
        minSubstantiveWords: 0,
        uniqueWordRatio: 0,
        maxRepeatedCharPct: 0,
      });
      expect(result.valid).toBe(true);
    });
  });

  describe("edge cases", () => {
    it("handles empty string", () => {
      const result = validate("");
      expect(result.valid).toBe(false);
    });

    it("handles whitespace-only string", () => {
      const result = validate("   ");
      expect(result.valid).toBe(false);
    });

    it("handles mixed case stop words", () => {
      const result = validate("HEY EVERYONE NICE TO MEET YOU ALL HERE", {
        minChars: 1,
        minWords: 1,
        minSubstantiveWords: 3,
      });
      expect(result.valid).toBe(false);
    });

    it("handles punctuation around substantive words", () => {
      // "kevin" "studying" "computer" "science" should all count
      const result = validate(
        "Hi! I'm Kevin, studying computer science. Love it!",
      );
      expect(result.valid).toBe(true);
    });
  });

  describe("other scripts and languages", () => {
    it.each([
      ["Russian", "Всем привет! Меня зовут Анна, я изучаю биологию и люблю фотографию."],
      ["Ukrainian", "Привіт, мене звати Олег, навчаюся на інженера, граю на гітарі."],
      ["Arabic", "مرحبا، اسمي أحمد وأدرس علوم الحاسوب في جامعة دريكسل وأحب كرة القدم."],
      ["Chinese", "大家好，我叫王伟，来自北京，主修计算机科学，喜欢打篮球和看电影。"],
      ["Japanese", "はじめまして、田中と申します。東京から来ました。生物学を勉強しています。"],
      ["Korean", "안녕하세요, 저는 김민수입니다. 서울에서 왔고 경영학을 전공합니다."],
      ["Hindi", "नमस्ते, मेरा नाम प्रिया है और मैं कंप्यूटर विज्ञान पढ़ती हूँ।"],
      ["Thai", "สวัสดีครับ ผมชื่อสมชาย เรียนวิศวกรรมศาสตร์ ชอบเล่นฟุตบอลและฟังเพลง"],
      ["Spanish", "¡Hola! Soy José, estudio ingeniería química y juego fútbol."],
      ["Vietnamese", "Xin chào, mình tên Hương, học ngành thiết kế, thích nấu ăn."],
    ])("accepts an introduction in %s", (_language, content) => {
      expect(validate(content)).toEqual({ valid: true });
    });

    it.each([
      ["Chinese, too short", "你好", "characters"],
      ["Chinese, one phrase over and over", "你好你好你好你好你好你好你好你好你好你好你好你好你好", "repeated"],
      ["Russian, one word over and over", "привет привет привет привет привет привет", "repeated words"],
      ["Only emoji and punctuation", "🎉 🎉🎊 !!! ??? ... 🐉 ~~~ *** ((())) ---", "substantive"],
    ])("still refuses %s", (_what, content, reason) => {
      const result = validate(content);
      expect(result.valid).toBe(false);
      expect(result.reason).toContain(reason);
    });
  });
});
