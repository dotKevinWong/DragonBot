"use client";

import { useCallback, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Image from "next/image";
import type { PublicLeaderboardEntry } from "@/lib/leaderboard";
import { LeaderboardTable } from "@/components/leaderboard-table";
import { LEADERBOARD_PAGE_SIZE, LeaderboardPager } from "@/components/leaderboard-pager";
import { LoadError, PageSpinner } from "@/components/ui/status";
import { loadPublicLeaderboard, type LeaderboardLoad } from "@/lib/page-loads";
import { useFocusFallback } from "@/lib/use-focus-fallback";
import { useLeaderboardPage } from "@/lib/use-leaderboard-page";

export default function PublicLeaderboardPage() {
  const params = useParams();
  const guildId = params.guildId as string;
  const [guildName, setGuildName] = useState<string | null>(null);
  const load = useCallback(
    (options: LeaderboardLoad<PublicLeaderboardEntry>) => loadPublicLeaderboard({ ...options, setGuildName }),
    [],
  );
  const { entries, loading, error, page, setPage, hasMore, pageLoading, retry } = useLeaderboardPage(guildId, load);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useFocusFallback(() => headingRef.current);

  return (
    <main className="min-h-screen bg-dc-bg-primary text-dc-text-primary">
      <div className="max-w-2xl mx-auto px-4 py-8">
        {/* Header */}
        <div className="flex items-center gap-3 mb-6">
          <Image src="/dragonbot.png" alt="DragonBot" width={36} height={36} className="rounded-lg" />
          <div className="min-w-0">
            <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-bold">Leaderboard</h1>
            <p className="text-dc-text-muted text-sm truncate">{guildName ?? guildId}</p>
          </div>
        </div>

        {loading && <PageSpinner />}

        {error && <LoadError text={error} onRetry={retry} />}

        {!loading && !error && entries.length === 0 && (
          <div className="bg-dc-bg-secondary border border-dc-border rounded-lg p-8 text-center">
            <p className="text-dc-text-muted">No XP data yet.</p>
          </div>
        )}

        {!loading && !error && entries.length > 0 && (
          <div className={pageLoading ? "opacity-60 transition-opacity" : "transition-opacity"}>
            <LeaderboardTable entries={entries} startRank={page * LEADERBOARD_PAGE_SIZE + 1} />
            <LeaderboardPager page={page} rows={entries.length} hasMore={hasMore} loading={pageLoading} onChange={setPage} />
          </div>
        )}

        <p className="text-xs text-dc-text-muted mt-4 text-center">
          Powered by DragonBot
        </p>
      </div>
    </main>
  );
}
