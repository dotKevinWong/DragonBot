"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/status";
import { announce } from "@/lib/announce";
import { refusalText, sendJson } from "@/lib/client-fetch";

export default function OAuthPage() {
  return (
    <Suspense fallback={
      <main className="min-h-screen flex items-center justify-center">
        <Spinner size="w-8 h-8" />
        <span className="sr-only">Loading</span>
      </main>
    }>
      <OAuthContent />
    </Suspense>
  );
}

/** Whose link it is, as POST /api/auth answers with `preview`. */
interface Account {
  discord_id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
}

const FAILED = "Something went wrong. Please try again.";

function OAuthContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token");
  const [status, setStatus] = useState<"loading" | "confirm" | "success" | "error">("loading");
  const [account, setAccount] = useState<Account | null>(null);
  const [error, setError] = useState<string | null>(null);
  const didRun = useRef(false);
  const name = account && (account.display_name ?? account.username ?? account.discord_id);

  useEffect(() => {
    if (status === "loading") announce("Authenticating");
    if (status === "confirm") announce(`Sign in as ${name}?`);
    if (status === "success") announce("Redirecting to dashboard");
    if (status === "error") announce(`Authentication failed. ${error ?? ""}`, "assertive");
  }, [status, error, name]);

  /** Sends the token; `onOk` gets the answer. Any failure is shown. */
  async function send(preview: boolean, onOk: (body: Account) => void) {
    try {
      const res = await sendJson("/api/auth", "POST", preview ? { token, preview } : { token });
      if (res.ok) return onOk(await res.json());
      setError(await refusalText(res, FAILED));
    } catch {
      setError(FAILED);
    }
    setStatus("error");
  }

  // The link names the account first and signs in on a press, so nobody ends up in someone else's account
  useEffect(() => {
    // Once, also in React strict mode
    if (didRun.current) return;
    didRun.current = true;
    if (!token) {
      setStatus("error");
      setError("No token provided.");
      return;
    }
    void send(true, (owner) => { setAccount(owner); setStatus("confirm"); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function signIn() {
    setStatus("loading");
    void send(false, () => {
      setStatus("success");
      window.history.replaceState({}, "", "/oauth");
      window.location.href = "/dashboard/profile";
    });
  }

  return (
    <main className="min-h-screen flex items-center justify-center">
      <div className="max-w-sm w-full text-center px-6">
        {status === "loading" && (
          <div className="flex flex-col items-center gap-4">
            <Spinner size="w-8 h-8" />
            <p className="text-dc-text-secondary">Authenticating...</p>
          </div>
        )}
        {status === "confirm" && account && (
          <div className="bg-dc-bg-secondary border border-dc-border rounded-lg p-8">
            {account.avatar_url && <img src={account.avatar_url} alt="" className="w-14 h-14 rounded-full mx-auto mb-4" />}
            <h1 className="text-xl font-semibold mb-1 break-words">Sign in as {name}?</h1>
            {account.username && <p className="text-dc-text-muted text-sm break-words">{account.username}</p>}
            <Button autoFocus className="w-full mt-6 mb-4" onClick={signIn}>Sign in</Button>
            <p className="text-dc-text-muted text-xs">
              Not your Discord account? Close this page and use <code className="bg-dc-bg-tertiary px-1.5 py-0.5 rounded text-dc-accent-text">/login</code> in Discord yourself.
            </p>
          </div>
        )}
        {status === "success" && (
          <div className="flex flex-col items-center gap-4">
            <div className="w-12 h-12 rounded-full bg-dc-success/20 flex items-center justify-center">
              <span className="text-dc-success-text text-xl">✓</span>
            </div>
            <p className="text-dc-text-secondary">Redirecting to dashboard...</p>
          </div>
        )}
        {status === "error" && (
          <div className="bg-dc-bg-secondary border border-dc-border rounded-lg p-8">
            <div className="w-12 h-12 rounded-full bg-dc-danger/20 flex items-center justify-center mx-auto mb-4">
              <span className="text-dc-danger-text text-xl">✕</span>
            </div>
            <h1 className="text-xl font-semibold mb-2">Authentication Failed</h1>
            <p className="text-dc-danger-text mb-4">{error}</p>
            <p className="text-dc-text-muted text-sm">
              Please use <code className="bg-dc-bg-tertiary px-1.5 py-0.5 rounded text-dc-accent-text text-xs">/login</code> in Discord to get a new link.
            </p>
          </div>
        )}
      </div>
    </main>
  );
}
