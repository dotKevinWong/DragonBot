import { describe, expect, it } from "vitest";
import { canWriteScope, missingFieldScope, missingScopeNote, type WriteScope } from "@/lib/viewer-scopes";

// Audit B1 follow-up: the client-side check that decides whether a feature page shows its write
// controls. It must agree with the write routes, which allow the scope or "*" (grantsScope).

const SCOPES: WriteScope[] = ["schedules", "youtube", "suggestions"];

describe("canWriteScope", () => {
  for (const scope of SCOPES) {
    describe(scope, () => {
      it("allows full access", () => {
        expect(canWriteScope(["*"], scope)).toBe(true);
        expect(canWriteScope(["welcome", "*"], scope)).toBe(true);
      });

      it("allows the scope itself, alone or among others", () => {
        expect(canWriteScope([scope], scope)).toBe(true);
        expect(canWriteScope(["welcome", scope, "xp"], scope)).toBe(true);
      });

      it("refuses other scopes and no grants", () => {
        expect(canWriteScope([], scope)).toBe(false);
        expect(canWriteScope(["welcome"], scope)).toBe(false);
        expect(canWriteScope(SCOPES.filter((s) => s !== scope), scope)).toBe(false);
        expect(canWriteScope([scope.toUpperCase()], scope)).toBe(false);
        expect(canWriteScope([`${scope} `], scope)).toBe(false);
      });

      it("treats unknown grants as allowed (not loaded, failed, or no array in the response)", () => {
        for (const unknownGrants of [undefined, null, "*", scope, {}, 1, true]) {
          expect(canWriteScope(unknownGrants, scope)).toBe(true);
        }
      });

      it("ignores non-string entries", () => {
        expect(canWriteScope([1, null, { scope }], scope)).toBe(false);
        expect(canWriteScope([1, scope], scope)).toBe(true);
      });
    });
  }
});

describe("missingScopeNote", () => {
  it("names the scope in one line", () => {
    expect(missingScopeNote("schedules")).toBe("You need the schedules permission to make changes.");
    expect(missingScopeNote("youtube")).toBe("You need the youtube permission to make changes.");
    expect(missingScopeNote("suggestions")).toBe("You need the suggestions permission to make changes.");
    expect(missingScopeNote("*")).toBe("You need Manage Server or full dashboard access to make changes.");
  });
});

describe("missingFieldScope", () => {
  it("is null when the caller may change every field", () => {
    for (const scopes of [["welcome"], ["*"], ["xp", "welcome"], undefined, "*"]) {
      expect(missingFieldScope(scopes, ["welcomeMessage", "isWelcomeEnabled"])).toBeNull();
    }
  });

  it("names the first scope the caller lacks", () => {
    expect(missingFieldScope(["welcome"], ["logChannelId"])).toBe("logging");
    expect(missingFieldScope(["welcome"], ["welcomeMessage", "xpMin"])).toBe("xp");
    expect(missingFieldScope([], ["introRoleId"])).toBe("intro_gate");
  });

  it("needs full access for the honeypot and for a field without a scope", () => {
    expect(missingFieldScope(["moderation", "logging"], ["honeypotAction"])).toBe("*");
    expect(missingFieldScope(["moderation"], ["somethingNew"])).toBe("*");
  });
});
