import { describe, expect, it } from "vitest";
import { buildProfilePatch, type Profile } from "@/lib/profile-patch";
import { profileUpdateSchema } from "@/lib/validators";

const SAVED: Profile = {
  name: "Sam", pronouns: null, major: "CS", college: null, year: null, plan: null, description: "x".repeat(2000), coop1: null, coop2: null, coop3: null, clubs: ["Chess"],
  birthMonth: 5, birthDay: 6, birthYear: 2004, isProfileDisabled: true, isVerified: true, verifiedAt: null,
};

describe("buildProfilePatch", () => {
  it.each<[string, Partial<Profile>, object]>([
    ["nothing", {}, {}],
    ["one text", { name: "Alex" }, { name: "Alex" }],
    ["a cleared text and the switch", { major: null, isProfileDisabled: false }, { major: null, isProfileDisabled: false }],
    ["the day: the whole birthday", { birthDay: 7 }, { birthMonth: 5, birthDay: 7, birthYear: 2004 }],
    ["the year: the whole birthday", { birthYear: null }, { birthMonth: 5, birthDay: 6, birthYear: null }],
    ["a removed birthday", { birthMonth: null, birthDay: null, birthYear: null }, { birthMonth: null, birthDay: null, birthYear: null }],
  ])("sends %s", (_name, edits, body) => {
    const patch = buildProfilePatch({ ...SAVED, ...edits }, SAVED);
    expect(patch).toEqual(body);
    expect(profileUpdateSchema.safeParse(patch).success).toBe(true);
  });

  it("sends every field the form edits", () => {
    const edited: Profile = {
      ...SAVED, name: "1", pronouns: "2", major: "3", college: "4", year: "5", plan: "6", description: "7", coop1: "8", coop2: "9", coop3: "10",
      birthMonth: 1, birthDay: 2, birthYear: 2000, isProfileDisabled: false,
    };
    const { clubs: _clubs, isVerified: _isVerified, verifiedAt: _verifiedAt, ...form } = edited;
    expect(buildProfilePatch(edited, SAVED)).toEqual(form);
  });
});
