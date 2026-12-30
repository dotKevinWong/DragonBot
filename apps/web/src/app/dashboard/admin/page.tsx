"use client";

import { useEffect, useRef, useState } from "react";
import { notFound } from "next/navigation";
import { LoadError, PageSpinner } from "@/components/ui/status";
import { loadVerificationStats } from "@/lib/page-loads";
import { useFocusFallback } from "@/lib/use-focus-fallback";
import type { VerificationStats } from "@/lib/verification-stats";

const HEAD_CLASS = "text-left text-xs font-semibold text-dc-text-secondary px-3 sm:px-4 py-3";
/** Long names, IDs and addresses wrap anywhere, so the table fits a phone. */
const CELL_CLASS = "px-3 sm:px-4 py-3 text-sm text-dc-text-secondary align-top wrap-anywhere";

/** A date with its year, in the viewer's time zone. */
function dateText(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

/** For the bot's owner: which Drexel addresses verified more than one Discord account. */
export default function VerificationsPage() {
  const [stats, setStats] = useState<VerificationStats | null>(null);
  const [isMissing, setIsMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0); // Try again loads once more
  const headingRef = useRef<HTMLHeadingElement>(null);
  useFocusFallback(() => headingRef.current);

  useEffect(() => {
    loadVerificationStats({ setStats, setIsMissing, setError });
  }, [attempt]);

  if (isMissing) notFound(); // the same page as an address that doesn't exist
  if (error) return <LoadError text={error} onRetry={() => { setError(null); setAttempt((n) => n + 1); }} />;
  if (!stats) return <PageSpinner />;

  const totals: [string, number][] = [
    ["Verified accounts", stats.verifiedAccounts],
    ["Addresses", stats.mailboxes],
    ["Used more than once", stats.reused.length],
  ];

  return (
    <div className="max-w-3xl">
      <div className="mb-6">
        <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-bold">Verifications</h1>
        <p className="text-dc-text-muted text-sm mt-0.5">Drexel addresses that verified more than one Discord account</p>
      </div>

      <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6">
        {totals.map(([label, value]) => (
          <div key={label} className="bg-dc-bg-secondary border border-dc-border rounded-lg px-4 py-3">
            <dt className="text-xs text-dc-text-muted">{label}</dt>
            <dd className="text-xl font-semibold">{value.toLocaleString("en-US")}</dd>
          </div>
        ))}
      </dl>

      {stats.reused.length === 0 ? (
        <div className="bg-dc-bg-secondary border border-dc-border rounded-lg p-8 text-center">
          <p className="text-dc-text-muted">No address is used by more than one account.</p>
        </div>
      ) : (
        <div className="bg-dc-bg-secondary border border-dc-border rounded-lg overflow-hidden">
          <table className="w-full table-fixed">
            <caption className="sr-only">Addresses used by more than one account</caption>
            <thead>
              <tr>
                <th scope="col" className={HEAD_CLASS}>Account</th>
                <th scope="col" className={HEAD_CLASS}>Address as entered</th>
                <th scope="col" className={`${HEAD_CLASS} w-24 sm:w-36`}>Verified</th>
              </tr>
            </thead>
            {stats.reused.map(({ mailbox, accounts }) => (
              <tbody key={mailbox}>
                <tr className="border-t border-dc-border bg-dc-bg-tertiary/50">
                  <th scope="rowgroup" colSpan={3} className="text-left text-sm font-semibold px-3 sm:px-4 py-2.5 wrap-anywhere">
                    {mailbox}
                    <span className="ml-2 text-xs font-normal text-dc-text-muted">{accounts.length} accounts</span>
                  </th>
                </tr>
                {accounts.map((account) => (
                  <tr key={account.discordId} className="border-t border-dc-border">
                    <td className={CELL_CLASS}>
                      <span className="block text-dc-text-primary font-medium">{account.name ?? "Unknown name"}</span>
                      <span className="block text-xs text-dc-text-muted">{account.discordId}</span>
                    </td>
                    <td className={CELL_CLASS}>{account.address}</td>
                    <td className={CELL_CLASS}>{account.verifiedAt ? dateText(account.verifiedAt) : "Unknown"}</td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      )}

      <p className="text-xs text-dc-text-muted mt-4">
        Only an account&apos;s latest address is stored, so an address it used before isn&apos;t counted. A +tag in an address is ignored.
      </p>
    </div>
  );
}
