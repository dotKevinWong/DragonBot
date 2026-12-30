/** The signed-in user's profile, as GET and PATCH /api/profile return it and the profile page uses it. */
export interface Profile {
  name: string | null;
  pronouns: string | null;
  major: string | null;
  college: string | null;
  year: string | null;
  plan: string | null;
  description: string | null;
  coop1: string | null;
  coop2: string | null;
  coop3: string | null;
  clubs: string[] | null;
  birthMonth: number | null;
  birthDay: number | null;
  birthYear: number | null;
  isProfileDisabled: boolean;
  isVerified: boolean;
  verifiedAt: string | null;
}

/** The fields the form edits one by one. */
const SINGLE_FIELDS = [
  "name",
  "pronouns",
  "major",
  "college",
  "year",
  "plan",
  "description",
  "coop1",
  "coop2",
  "coop3",
  "isProfileDisabled",
] as const satisfies readonly (keyof Profile)[];

/** One date, saved as a whole: the route takes a month only with its day. */
export const BIRTHDAY_FIELDS = ["birthMonth", "birthDay", "birthYear"] as const satisfies readonly (keyof Profile)[];

/**
 * The PATCH /api/profile body the profile page sends on save: the fields this tab changed, so a tab loaded before
 * another change doesn't put the old values back. The birthday goes as a whole when any part of it changed.
 *
 * @param profile the profile as edited in this tab
 * @param saved   the profile as last loaded or saved
 */
export function buildProfilePatch(profile: Profile, saved: Profile): Partial<Profile> {
  const changed = (key: keyof Profile): boolean => profile[key] !== saved[key];
  const keys = [...SINGLE_FIELDS.filter(changed), ...(BIRTHDAY_FIELDS.some(changed) ? BIRTHDAY_FIELDS : [])];
  return Object.fromEntries(keys.map((key) => [key, profile[key]]));
}
