/**
 * Pure XP/level math utilities.
 * MEE6-style formula: XP required for level N = 5 * N^2 + 50 * N + 100
 */

/** XP required to go from level (N-1) to level N. */
function xpForLevel(level: number): number {
  return 5 * level * level + 50 * level + 100;
}

/** Total cumulative XP required to reach a given level from 0. */
function totalXpForLevel(level: number): number {
  let total = 0;
  for (let i = 1; i <= level; i++) {
    total += xpForLevel(i);
  }
  return total;
}

/** Calculate the current level from a total XP amount. */
export function levelFromXp(totalXp: number): number {
  let level = 0;
  let xpNeeded = 0;
  while (true) {
    const next = xpForLevel(level + 1);
    if (xpNeeded + next > totalXp) break;
    xpNeeded += next;
    level++;
  }
  return level;
}

const MAX_INTEGER = 2 ** 31 - 1;

/** The total XP at which each level starts, from level 1 up to what an integer column holds. */
export const LEVEL_THRESHOLDS: readonly number[] = (() => {
  const thresholds: number[] = [];
  let total = 0;
  for (let level = 1; (total += xpForLevel(level)) <= MAX_INTEGER; level++) thresholds.push(total);
  return thresholds;
})();

/** Random XP in the range [min, max] (inclusive). */
export function randomXp(min: number, max: number): number {
  if (min > max) [min, max] = [max, min];
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/** XP progress within the current level: { current, required } */
export function xpProgress(totalXp: number, level: number): { current: number; required: number } {
  const baseXp = totalXpForLevel(level);
  const current = totalXp - baseXp;
  const required = xpForLevel(level + 1);
  return { current, required };
}

/** A progress bar of `length` characters, for example ▰▰▰▱▱▱▱▱ for 3 of 8. */
export function progressBar(current: number, total: number, length: number): string {
  const ratio = total > 0 ? Math.max(0, Math.min(1, current / total)) : 0;
  const filled = Math.round(ratio * length);
  return "▰".repeat(filled) + "▱".repeat(length - filled);
}
