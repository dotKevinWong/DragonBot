// Which dashboard write controls to show. GET /api/server/[guildId] returns the
// caller's grants as `viewerScopes`: ["*"] for the owner, Administrator, Manage Server or a "*" grant,
// otherwise their guild_admins scopes. The write routes check the same grants and answer 403 without
// the scope; the pages use this to hide or disable the controls instead. No React here: the pure checks are unit-tested.
import { grantsScope, requiredScopesForFields, type PermissionScope } from "@dragonbot/db/permissions";

/** The scope a page's or settings panel's write controls need; "*" is full access. */
export type WriteScope = PermissionScope;

/**
 * Whether the caller may make changes that need `scope`: a "*" grant or the scope itself.
 * Unknown access (not loaded yet, the request failed, or a response without the field) counts as
 * allowed, so a user with the scope never loses a control; the server still enforces the scope.
 */
export function canWriteScope(viewerScopes: unknown, scope: WriteScope): boolean {
  if (!Array.isArray(viewerScopes)) return true;
  return grantsScope(viewerScopes.filter((s): s is string => typeof s === "string"), scope);
}

/** The first scope the caller lacks for changing these settings fields, or null when they may change them all. */
export function missingFieldScope(viewerScopes: unknown, fields: Iterable<string>): WriteScope | null {
  const required = requiredScopesForFields(fields) as WriteScope[];
  return required.find((scope) => !canWriteScope(viewerScopes, scope)) ?? null;
}

/** The one-line note a page or settings panel shows when its controls are hidden or disabled. */
export function missingScopeNote(scope: WriteScope): string {
  if (scope === "*") return "You need Manage Server or full dashboard access to make changes.";
  return `You need the ${scope} permission to make changes.`;
}
