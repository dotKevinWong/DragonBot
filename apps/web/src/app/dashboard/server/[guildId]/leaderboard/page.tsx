"use client";

import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { LeaderboardTable } from "@/components/leaderboard-table";
import { LEADERBOARD_PAGE_SIZE, LeaderboardPager } from "@/components/leaderboard-pager";
import { LoadError, PageSpinner } from "@/components/ui/status";
import { getSameOrigin } from "@/lib/client-fetch";
import { loadServerLeaderboard } from "@/lib/page-loads";
import { useFocusFallback } from "@/lib/use-focus-fallback";
import { useLeaderboardPage } from "@/lib/use-leaderboard-page";

export default function LeaderboardPage() {
  const params = useParams();
  const guildId = params.guildId as string;
  const { entries, loading, error, page, setPage, hasMore, pageLoading, retry } = useLeaderboardPage(guildId, loadServerLeaderboard);
  const [isAdmin, setIsAdmin] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useFocusFallback(() => headingRef.current);

  useEffect(() => {
    // Check if user has admin access (to show/hide settings link)
    getSameOrigin(`/api/server/${guildId}`)
      .then((res) => { if (res.ok) setIsAdmin(true); })
      .catch(() => {});
  }, [guildId]);

  if (loading) return <PageSpinner />;
  if (error) return <LoadError text={error} onRetry={retry} />;

  return (
    <div className="max-w-2xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-bold">Leaderboard</h1>
          <p className="text-dc-text-muted text-sm mt-0.5">Top members by XP</p>
        </div>
        {isAdmin && (
          <Link
            href={`/dashboard/server/${guildId}`}
            className="text-sm text-dc-accent-text hover:underline"
          >
            ← Back to Settings
          </Link>
        )}
      </div>

      {entries.length === 0 ? (
        <div className="bg-dc-bg-secondary border border-dc-border rounded-lg p-8 text-center">
          <p className="text-dc-text-muted">No XP data yet. XP is earned by sending messages in the server.</p>
        </div>
      ) : (
        <div className={pageLoading ? "opacity-60 transition-opacity" : "transition-opacity"}>
          <LeaderboardTable entries={entries} startRank={page * LEADERBOARD_PAGE_SIZE + 1} />
          <LeaderboardPager page={page} rows={entries.length} hasMore={hasMore} loading={pageLoading} onChange={setPage} />
        </div>
      )}

      <p className="text-xs text-dc-text-muted mt-4">
        Note: Leaderboard data is synced from the bot every few hours. Recent XP may not be reflected yet.
      </p>
    </div>
  );
}
