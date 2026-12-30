"use client";

import { LoadError } from "@/components/ui/status";

/** Shown in place of a dashboard page that broke while drawing. The server list and sidebar stay. */
export default function DashboardError({ reset }: { reset: () => void }) {
  return (
    <div className="max-w-2xl">
      <h1 className="text-2xl font-bold mb-2">Something went wrong</h1>
      <LoadError text="This page couldn't be shown." onRetry={reset} />
    </div>
  );
}
