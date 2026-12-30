import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { announce } from "@/lib/announce";

/** Rows per leaderboard page. Pages ask for one extra row to know whether a next page exists. */
export const LEADERBOARD_PAGE_SIZE = 10;

/** The API query for a zero-based page. */
export function leaderboardPageQuery(page: number): string {
  return `offset=${page * LEADERBOARD_PAGE_SIZE}&limit=${LEADERBOARD_PAGE_SIZE + 1}`;
}

/** Splits a fetched page into the rows to show and whether there are more. */
export function splitLeaderboardPage<T>(rows: T[]): { rows: T[]; hasMore: boolean } {
  return { rows: rows.slice(0, LEADERBOARD_PAGE_SIZE), hasMore: rows.length > LEADERBOARD_PAGE_SIZE };
}

export function LeaderboardPager({ page, rows, hasMore, loading, onChange }: {
  page: number;
  /** How many rows the page shows. While another page loads these are still the old one's. */
  rows: number;
  hasMore: boolean;
  loading: boolean;
  onChange: (page: number) => void;
}) {
  const first = page * LEADERBOARD_PAGE_SIZE + 1;
  const last = first + (loading ? LEADERBOARD_PAGE_SIZE : rows) - 1;
  const shown = first === last ? `Rank ${first}` : `Ranks ${first}–${last}`;
  const wasLoading = useRef(loading);
  // Once the new page's rows are there: a press changes `page` before the loading starts
  useEffect(() => {
    if (wasLoading.current && !loading) announce(shown.replace("–", " to "));
    wasLoading.current = loading;
  }, [loading, shown]);

  if (page === 0 && !hasMore) return null;
  return (
    <div className="flex items-center justify-between gap-3 mt-3">
      <Button variant="secondary" inactive={page === 0 || loading} onClick={() => onChange(page - 1)}>
        ← Previous
      </Button>
      <span className="text-sm text-dc-text-muted">
        {shown}
      </span>
      <Button variant="secondary" inactive={!hasMore || loading} onClick={() => onChange(page + 1)}>
        Next →
      </Button>
    </div>
  );
}
