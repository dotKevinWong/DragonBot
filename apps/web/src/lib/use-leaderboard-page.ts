import { useEffect, useState } from "react";
import type { LeaderboardLoad } from "@/lib/page-loads";

/**
 * The state of a leaderboard page: its rows, which page they are, and what a load left behind. It loads on
 * the first render, on a change of page and on `retry`. `load` must be the same function on every render.
 */
export function useLeaderboardPage<T>(guildId: string, load: (options: LeaderboardLoad<T>) => () => void) {
  const [entries, setEntries] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [pageLoading, setPageLoading] = useState(false);
  const [attempt, setAttempt] = useState(0); // Try again loads once more

  useEffect(
    () => load({ guildId, page, setEntries, setHasMore, setError, setLoading, setPageLoading }),
    [load, guildId, page, attempt],
  );

  const retry = () => { setError(null); setLoading(true); setAttempt((n) => n + 1); };
  return { entries, loading, error, page, setPage, hasMore, pageLoading, retry };
}
