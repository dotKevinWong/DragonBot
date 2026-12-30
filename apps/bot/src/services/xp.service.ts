import type { Logger } from "pino";
import type { XpRepository, XpRow, XpWriteMode } from "../repositories/xp.repository.js";
import type { XpArchiveSnapshotEntry } from "../repositories/xp-archive.repository.js";
import { isRefusedValue } from "../utils/db-errors.js";
import { levelFromXp, randomXp, xpProgress } from "../utils/xp.js";

interface XpEntry {
  totalXp: number;
  level: number;
  messageCount: number;      // all messages sent
  xpMessageCount: number;    // messages that earned XP (passed cooldown)
  lastMessageAt: number;     // epoch ms for fast cooldown checks
  dirty: boolean;
  /** Bumped on every in-place change, so a flush only marks an entry clean if it didn't change while being written. */
  version: number;
  /** The counts of this entry that the database already has. A flush adds only what was earned on top of them. */
  saved: XpCounts;
  /** Set by a reset or restore: the next flush replaces the stored row instead of adding to it. */
  replace: boolean;
  /** Bumped by every reset, so a write that began before it isn't taken for it. */
  resets: number;
}

interface XpCounts {
  totalXp: number;
  messageCount: number;
  xpMessageCount: number;
}

/** One batch sent to the database, with what each entry looked like when it was built. */
interface XpWrite {
  rows: XpRow[];
  mode: XpWriteMode;
  writtenAt: Date;
  sent: { entry: XpEntry; counts: XpCounts; version: number; resets: number }[];
}

interface DirtyEntry {
  guildId: string;
  discordId: string;
  entry: XpEntry;
}

interface XpProcessResult {
  leveledUp: boolean;
  newLevel: number;
  xpGained: number;
}

interface XpRankInfo {
  totalXp: number;
  level: number;
  rank: number;
  totalUsers: number;
  messageCount: number;
  xpMessageCount: number;
  currentLevelXp: number;
  requiredLevelXp: number;
}

export interface LeaderboardEntry {
  discordId: string;
  totalXp: number;
  level: number;
  messageCount: number;
  xpMessageCount: number;
  rank: number;
}

interface GuildXpSettings {
  xpMin: number;
  xpMax: number;
  xpCooldownSeconds: number;
}

/** Longest leaderboard found by one scan. Longer lists sort every member, which is faster for them. */
const MAX_SCAN_LIMIT = 100;

/** Rows per write. */
const BATCH_SIZE = 500;

/** Rounds one flush makes. Each has a new time, so a second is hardly ever needed; more mean that something is wrong. */
const MAX_FLUSH_ROUNDS = 5;

const NOTHING: Readonly<XpCounts> = { totalXp: 0, messageCount: 0, xpMessageCount: 0 };

function countsOf(entry: XpCounts): XpCounts {
  return { totalXp: entry.totalXp, messageCount: entry.messageCount, xpMessageCount: entry.xpMessageCount };
}

export class XpService {
  /** Every entry, keyed `guildId:discordId`. Flushes, stats and per-message lookups use this. */
  private xpMap = new Map<string, XpEntry>();
  /**
   * The same entry objects grouped by guild, then by discordId, so guild reads don't scan every guild. Each inner map
   * gets its keys in the same order as xpMap, so users tied on XP keep the same order. Kept in step by setEntry, the
   * only place entries are added or replaced; nothing removes entries.
   */
  private byGuild = new Map<string, Map<string, XpEntry>>();
  private isHydrated = false;
  private isFlushing = false;
  /** Settles when the last queued database step has finished. Never rejects. */
  private queue: Promise<unknown> = Promise.resolve();
  /** A flush that is queued and hasn't read any entry yet. */
  private queuedFlush: Promise<void> | null = null;
  /** A write that failed without telling whether the database saved it. The next flush repeats it exactly first. */
  private inDoubt: XpWrite | null = null;
  private lastWrittenAt = 0;

  constructor(
    private repo: XpRepository,
    private logger: Logger,
  ) {}

  /** Load all XP data from DB into memory. Call once at startup. */
  async hydrate(): Promise<void> {
    const rows = await this.repo.findAll();
    for (const row of rows) this.addStoredRow(row);
    this.isHydrated = true;
    this.logger.info({ entries: rows.length }, "XP data hydrated from database");
  }

  /**
   * Take in rows another process saved since this one loaded them, for every server or one. During a deploy the old
   * process saves its XP after the new one has started, so without this the new one shows, and archives, too little.
   * XP earned here and not saved yet stays on top. An entry with an unsaved reset or an unsettled write is left alone.
   */
  refresh(guildId?: string): Promise<void> {
    return this.enqueue(async () => {
      const rows = await this.repo.findAll(guildId);
      const unsettled = new Set(this.inDoubt?.sent.map((s) => s.entry));
      for (const row of rows) {
        const entry = this.xpMap.get(`${row.guildId}:${row.discordId}`);
        if (!entry) {
          this.addStoredRow(row);
          continue;
        }
        if (entry.replace || unsettled.has(entry)) continue;
        const unsavedXp = entry.totalXp - entry.saved.totalXp;
        entry.totalXp = row.totalXp + unsavedXp;
        entry.level = unsavedXp === 0 ? row.level : levelFromXp(entry.totalXp);
        entry.messageCount = row.messageCount + entry.messageCount - entry.saved.messageCount;
        entry.xpMessageCount = row.xpMessageCount + entry.xpMessageCount - entry.saved.xpMessageCount;
        entry.lastMessageAt = Math.max(entry.lastMessageAt, row.lastMessageAt?.getTime() ?? 0);
        entry.saved = countsOf(row);
      }
      this.logger.info({ entries: rows.length }, "XP data refreshed from database");
    });
  }

  /**
   * Process a message for XP. Entirely in-memory — no DB activity.
   * Returns result if XP was granted (including level-up info), or null if on cooldown.
   * Also returns null, without counting the message, until hydrate() has run: hydrate would overwrite the entry,
   * and a zeroed entry could post a false level-up.
   */
  processMessage(
    guildId: string,
    discordId: string,
    settings: GuildXpSettings,
  ): XpProcessResult | null {
    if (!this.isHydrated) return null;

    const key = `${guildId}:${discordId}`;
    const now = Date.now();

    let entry = this.xpMap.get(key);
    if (!entry) {
      entry = { totalXp: 0, level: 0, messageCount: 0, xpMessageCount: 0, lastMessageAt: 0, dirty: false, version: 0, saved: NOTHING, replace: false, resets: 0 };
      this.setEntry(guildId, discordId, entry);
    }

    // Always count the message, regardless of cooldown
    entry.messageCount++;
    entry.dirty = true;
    entry.version++;

    // Cooldown check — only gates XP, not message counting
    const cooldownMs = settings.xpCooldownSeconds * 1000;
    if (now - entry.lastMessageAt < cooldownMs) {
      return null;
    }

    // Grant XP
    const xpGained = randomXp(settings.xpMin, settings.xpMax);
    const previousLevel = entry.level;
    entry.totalXp += xpGained;
    entry.xpMessageCount++;
    entry.lastMessageAt = now;

    // Check for level-up
    const newLevel = levelFromXp(entry.totalXp);
    entry.level = newLevel;

    return {
      leveledUp: newLevel > previousLevel,
      newLevel,
      xpGained,
    };
  }

  /** Get a user's rank info within a guild. Reads from memory only. */
  getRank(guildId: string, discordId: string): XpRankInfo | null {
    const key = `${guildId}:${discordId}`;
    const entry = this.xpMap.get(key);

    if (!entry) return null;

    // The position a stable sort by XP (descending) would give: everyone with more XP, plus everyone tied who comes
    // first in insertion order
    const guildEntries = this.byGuild.get(guildId)!;
    let rank = 1;
    let beforeTarget = true;
    for (const [id, other] of guildEntries) {
      if (id === discordId) {
        beforeTarget = false;
      } else if (other.totalXp > entry.totalXp || (beforeTarget && other.totalXp === entry.totalXp)) {
        rank++;
      }
    }
    const progress = xpProgress(entry.totalXp, entry.level);

    return {
      totalXp: entry.totalXp,
      level: entry.level,
      rank,
      totalUsers: guildEntries.size,
      messageCount: entry.messageCount,
      xpMessageCount: entry.xpMessageCount,
      currentLevelXp: progress.current,
      requiredLevelXp: progress.required,
    };
  }

  /** Get the top N users by XP for a guild. Reads from memory only. */
  getLeaderboard(guildId: string, limit = 10): LeaderboardEntry[] {
    return this.topEntries(guildId, limit).map(([discordId, e], i) => ({
      discordId,
      totalXp: e.totalXp,
      level: e.level,
      messageCount: e.messageCount,
      xpMessageCount: e.xpMessageCount,
      rank: i + 1,
    }));
  }

  /** The guild's first `limit` entries by XP, highest first. Users tied on XP stay in insertion order. */
  private topEntries(guildId: string, limit: number): [string, XpEntry][] {
    const guildEntries = this.byGuild.get(guildId) ?? new Map<string, XpEntry>();
    if (limit <= 0 || limit > MAX_SCAN_LIMIT || limit * 10 > guildEntries.size) {
      return [...guildEntries].sort(([, a], [, b]) => b.totalXp - a.totalXp).slice(0, limit);
    }

    // A short list from a large guild: keep only the best so far instead of sorting everyone
    const top: [string, XpEntry][] = [];
    for (const item of guildEntries) {
      const xp = item[1].totalXp;
      if (top.length === limit) {
        if (xp <= top[limit - 1]![1].totalXp) continue;
        top.pop();
      }
      let at = top.length;
      while (at > 0 && top[at - 1]![1].totalXp < xp) at--;
      top.splice(at, 0, item);
    }
    return top;
  }

  /** Reset a user's XP in a guild. */
  resetUser(guildId: string, discordId: string): boolean {
    const key = `${guildId}:${discordId}`;
    const entry = this.xpMap.get(key);
    if (!entry) return false;

    this.zero(entry);
    return true;
  }

  /** Whether a flush is writing now. A flush asked for meanwhile waits for it. */
  get flushing(): boolean {
    return this.isFlushing;
  }

  /**
   * Save every entry that has changed. When this resolves, everything earned before the call is in the database: if a
   * flush is already running, this waits for it and then flushes once more. Callers waiting together share that flush.
   */
  flush(): Promise<void> {
    this.queuedFlush ??= this.enqueue(async () => {
      this.queuedFlush = null;
      this.isFlushing = true;
      try {
        await this.flushInternal();
      } finally {
        this.isFlushing = false;
      }
    });
    return this.queuedFlush;
  }

  /** Run a database step after every step queued before it, whether or not they failed. */
  private enqueue<T>(step: () => Promise<T>): Promise<T> {
    const run = this.queue.then(step);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async flushInternal(): Promise<void> {
    // Another round only for entries that another process wrote at the very same time (see write)
    let unsaved = 0;
    for (let round = 1; round <= MAX_FLUSH_ROUNDS; round++) {
      unsaved = await this.flushRound();
      if (unsaved === 0) return;
    }
    // They are still dirty with nothing marked as saved, so the next flush writes the same XP
    this.logger.error({ unsaved, rounds: MAX_FLUSH_ROUNDS }, "XP flush gave up on entries the database kept leaving unwritten");
    throw new Error(`XP entries still not written after ${MAX_FLUSH_ROUNDS} rounds: ${unsaved}`);
  }

  /** Save the entries that are dirty now. Returns how many of them still have to be written. */
  private async flushRound(): Promise<number> {
    let count = 0;
    let unsaved = 0;
    // Settle this first: its XP may or may not be in the database, so nothing newer can be worked out for its entries
    if (this.inDoubt) {
      count += this.inDoubt.rows.length;
      await this.write(this.inDoubt);
    }

    const dirty: DirtyEntry[] = [];
    for (const [key, entry] of this.xpMap) {
      if (entry.dirty) {
        const [guildId, discordId] = key.split(":");
        dirty.push({ guildId: guildId!, discordId: discordId!, entry });
      }
    }
    count += dirty.length;

    if (count === 0) {
      this.logger.debug("XP flush skipped — no dirty entries");
      return 0;
    }

    const replaced = dirty.filter((e) => e.entry.replace);
    const added = dirty.filter((e) => !e.entry.replace);
    for (let i = 0; i < added.length; i += BATCH_SIZE) {
      const batch: DirtyEntry[] = [];
      // Checked again, since earlier batches' awaits let a reset in
      for (const e of added.slice(i, i + BATCH_SIZE)) (e.entry.replace ? replaced : batch).push(e);
      if (batch.length > 0) unsaved += await this.write(this.buildWrite(batch, "add"));
    }
    for (let i = 0; i < replaced.length; i += BATCH_SIZE) {
      unsaved += await this.write(this.buildWrite(replaced.slice(i, i + BATCH_SIZE), "replace"));
    }

    if (count > unsaved) this.logger.info({ count: count - unsaved }, "XP data flushed to database");
    return unsaved;
  }

  /** A batch with the entries' values as they are now. Send it in the same synchronous step. */
  private buildWrite(batch: DirtyEntry[], mode: XpWriteMode): XpWrite {
    // The time identifies the batch in the database (see batchUpsert), so no two may share one
    this.lastWrittenAt = Math.max(Date.now(), this.lastWrittenAt + 1);
    return {
      mode,
      writtenAt: new Date(this.lastWrittenAt),
      sent: batch.map(({ entry }) => ({ entry, counts: countsOf(entry), version: entry.version, resets: entry.resets })),
      rows: batch.map(({ guildId, discordId, entry }) => {
        const base = mode === "add" ? entry.saved : NOTHING;
        const totalXp = entry.totalXp - base.totalXp;
        return {
          guildId,
          discordId,
          totalXp,
          // When adding, only a new row uses this level; the repository works out the level of a sum
          level: mode === "add" ? levelFromXp(totalXp) : entry.level,
          messageCount: entry.messageCount - base.messageCount,
          xpMessageCount: entry.xpMessageCount - base.xpMessageCount,
          lastMessageAt: entry.lastMessageAt > 0 ? new Date(entry.lastMessageAt) : null,
        };
      }),
    };
  }

  /**
   * Send a batch, then record it as saved. Entries that changed meanwhile stay dirty for the next flush.
   * On a first attempt, a row that already has the batch's time got it from another process in the same millisecond, so
   * its entry isn't saved: it stays dirty and is in the count this returns. On a repeat, the batch itself put the time there.
   */
  private async write(write: XpWrite): Promise<number> {
    const isRepeat = write === this.inDoubt;
    let untouched: XpRow[];
    try {
      untouched = await this.repo.batchUpsert(write.rows, write.mode, write.writtenAt);
    } catch (err) {
      this.inDoubt = isRefusedValue(err) ? null : write;
      throw err;
    }
    this.inDoubt = null;
    const unsaved = new Set(isRepeat ? [] : untouched);
    for (const [i, { entry, counts, version, resets }] of write.sent.entries()) {
      if (unsaved.has(write.rows[i]!)) continue;
      if (entry.resets !== resets) continue; // reset since: its own write is still to come
      entry.saved = counts;
      entry.replace = false;
      if (entry.version === version) entry.dirty = false;
    }
    return unsaved.size;
  }

  /** Debug stats. */
  getStats(): { totalEntries: number; dirtyEntries: number; isHydrated: boolean } {
    let dirtyCount = 0;
    for (const entry of this.xpMap.values()) {
      if (entry.dirty) dirtyCount++;
    }
    return {
      totalEntries: this.xpMap.size,
      dirtyEntries: dirtyCount,
      isHydrated: this.isHydrated,
    };
  }

  /** Get a snapshot of all guild entries for archiving. */
  getGuildSnapshot(guildId: string): XpArchiveSnapshotEntry[] {
    return [...(this.byGuild.get(guildId) ?? [])].map(([discordId, e]) => ({
      discordId,
      totalXp: e.totalXp,
      level: e.level,
      messageCount: e.messageCount,
      xpMessageCount: e.xpMessageCount,
      lastMessageAt: e.lastMessageAt,
    }));
  }

  /** Zero all XP entries for a guild in memory. Mark dirty for flush. */
  resetAllInMemory(guildId: string): number {
    let count = 0;
    for (const entry of this.byGuild.get(guildId)?.values() ?? []) {
      this.zero(entry);
      count++;
    }
    return count;
  }

  /** Replace a guild's XP in memory with archived entries; members not among them go to zero. Marks dirty for flush. */
  rehydrateGuild(guildId: string, entries: XpArchiveSnapshotEntry[]): number {
    for (const entry of this.byGuild.get(guildId)?.values() ?? []) this.zero(entry);
    for (const e of entries) {
      this.setEntry(guildId, e.discordId, {
        totalXp: e.totalXp,
        level: e.level,
        messageCount: e.messageCount,
        xpMessageCount: e.xpMessageCount,
        lastMessageAt: e.lastMessageAt,
        dirty: true,
        // A new object, so a flush still holding the replaced one can't mark this one clean
        version: 0,
        saved: NOTHING,
        replace: true,
        resets: 0,
      });
    }
    return entries.length;
  }

  /** Add an entry for a database row. */
  private addStoredRow(row: XpRow): void {
    this.setEntry(row.guildId, row.discordId, {
      totalXp: row.totalXp,
      level: row.level,
      messageCount: row.messageCount,
      xpMessageCount: row.xpMessageCount,
      lastMessageAt: row.lastMessageAt ? row.lastMessageAt.getTime() : 0,
      dirty: false,
      version: 0,
      saved: countsOf(row),
      replace: false,
      resets: 0,
    });
  }

  /** Add or replace an entry in both maps. A replaced key keeps its place in both, as Map.set does. */
  private setEntry(guildId: string, discordId: string, entry: XpEntry): void {
    this.xpMap.set(`${guildId}:${discordId}`, entry);
    let guildEntries = this.byGuild.get(guildId);
    if (!guildEntries) {
      guildEntries = new Map();
      this.byGuild.set(guildId, guildEntries);
    }
    guildEntries.set(discordId, entry);
  }

  /** Zero an entry's XP and counts, and mark it dirty for the next flush. */
  private zero(entry: XpEntry): void {
    entry.totalXp = 0;
    entry.level = 0;
    entry.messageCount = 0;
    entry.xpMessageCount = 0;
    entry.lastMessageAt = 0;
    entry.dirty = true;
    entry.version++;
    entry.replace = true;
    entry.resets++;
  }
}
