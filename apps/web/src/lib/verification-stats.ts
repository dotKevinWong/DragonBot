import { eq, inArray } from "drizzle-orm";
import { mailboxOf } from "@dragonbot/db/contracts";
import { discordUserCache, users } from "@dragonbot/db/schema";
import { db } from "@/lib/db";

/** A verified account as the statistics list it. `D` is the type of its date: a string once it is JSON. */
interface MailboxAccount<D> {
  discordId: string;
  /** The stored Discord name, or null when none is stored. */
  name: string | null;
  /** The address as it was entered, with any +tag. */
  address: string;
  verifiedAt: D | null;
}

/** What GET /api/admin/verifications answers. */
export interface VerificationStats<D = string> {
  verifiedAccounts: number;
  mailboxes: number;
  /** The mailboxes used by more than one account, those with the most accounts first. */
  reused: { mailbox: string; accounts: MailboxAccount<D>[] }[];
}

/** The stored Discord names for these IDs. Nobody is looked up on Discord. */
async function readNames(ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ discordId: discordUserCache.discordId, displayName: discordUserCache.displayName, username: discordUserCache.username })
    .from(discordUserCache)
    .where(inArray(discordUserCache.discordId, ids));
  return new Map(rows.map((r) => [r.discordId, r.displayName || r.username]));
}

/** How many accounts are verified, with how many mailboxes, and which mailboxes more than one account used. */
export async function getVerificationStats(): Promise<VerificationStats<Date>> {
  const rows = await db
    .select({ discordId: users.discordId, email: users.email, verifiedAt: users.verifiedAt })
    .from(users)
    .where(eq(users.isVerified, true));

  const byMailbox = new Map<string, Omit<MailboxAccount<Date>, "name">[]>();
  for (const { discordId, email, verifiedAt } of rows) {
    if (!email) continue;
    const mailbox = mailboxOf(email);
    const accounts = byMailbox.get(mailbox) ?? [];
    accounts.push({ discordId, address: email, verifiedAt });
    byMailbox.set(mailbox, accounts);
  }

  const reused = [...byMailbox]
    .filter(([, accounts]) => accounts.length > 1)
    .sort(([a, x], [b, y]) => y.length - x.length || a.localeCompare(b));
  const names = await readNames(reused.flatMap(([, accounts]) => accounts.map((a) => a.discordId)));
  const time = (date: Date | null): number => date?.getTime() ?? Number.MAX_SAFE_INTEGER;

  return {
    verifiedAccounts: rows.length,
    mailboxes: byMailbox.size,
    reused: reused.map(([mailbox, accounts]) => ({
      mailbox,
      accounts: accounts
        .sort((a, b) => time(a.verifiedAt) - time(b.verifiedAt))
        .map(({ discordId, address, verifiedAt }) => ({ discordId, name: names.get(discordId) ?? null, address, verifiedAt })),
    })),
  };
}
