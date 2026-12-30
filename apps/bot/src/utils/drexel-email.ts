import { z } from "zod";

/** The only domains that count as Drexel addresses. Exact matches: no wildcards or other subdomains. */
export const DREXEL_EMAIL_DOMAINS = ["drexel.edu", "dragons.drexel.edu"];

/** The longest address a mailbox can have. */
export const MAX_EMAIL_LENGTH = 254;

const bareAddress = z.string().max(MAX_EMAIL_LENGTH).email();

/**
 * Returns the address trimmed and in lowercase when it is one bare Drexel address, otherwise null. Display names,
 * quotes, spaces and lists of addresses are refused. Store and mail only the returned value.
 */
export function normalizeDrexelEmail(input: string): string | null {
  const email = input.trim().toLowerCase();
  if (!bareAddress.safeParse(email).success) return null;
  const [, domain, ...rest] = email.split("@");
  if (rest.length > 0 || !domain || !DREXEL_EMAIL_DOMAINS.includes(domain)) return null;
  return email;
}
