import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Page not found | DragonBot" };

export default function NotFound() {
  return (
    <main className="min-h-screen flex items-center justify-center">
      <div className="max-w-sm text-center px-6">
        <h1 className="text-2xl font-bold mb-2">Page not found</h1>
        <p className="text-dc-text-muted mb-6">There is nothing at this address.</p>
        <div className="flex justify-center gap-4 text-sm">
          <Link prefetch={false} href="/" className="text-dc-accent-text hover:underline">Home</Link>
          <Link prefetch={false} href="/dashboard/profile" className="text-dc-accent-text hover:underline">Dashboard</Link>
        </div>
      </div>
    </main>
  );
}
