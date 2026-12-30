"use client";

import { useId, useLayoutEffect, useRef } from "react";
import { Button } from "./button";

/**
 * Asks before something that takes a row away. Render it while the question is open. It is a native modal
 * <dialog>, so the browser keeps the focus inside, starting on Cancel, and gives it back to the button
 * that opened it. If that button is gone (its row was deleted), the page decides where the focus goes:
 * see lib/use-focus-fallback.ts.
 */
export function ConfirmDialog({ title, confirmLabel, undoable, onConfirm, onCancel, children }: {
  title: string;
  confirmLabel: string;
  /** The confirm button is red only for what can't be undone. */
  undoable?: boolean;
  onConfirm: () => void;
  /** Cancel, Escape, or a click outside the box. */
  onCancel: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();

  // A layout effect: its cleanup runs while the dialog is still in the page, so close() can give the focus back
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      role="alertdialog"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-text`}
      onCancel={(e) => { e.preventDefault(); onCancel(); }}
      // Some browsers close on a second Escape without asking
      onClose={() => { if (!ref.current?.open) onCancel(); }}
      onClick={(e) => { if (e.target === e.currentTarget) onCancel(); }}
      className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-lg border border-dc-border bg-dc-bg-secondary text-dc-text-primary shadow-xl backdrop:bg-black/60"
    >
      {/* The box fills the dialog, so a click on the dialog itself is on the backdrop */}
      <div className="p-6">
        <h2 id={`${id}-title`} className="text-lg font-semibold mb-2">{title}</h2>
        <p id={`${id}-text`} className="text-sm text-dc-text-secondary mb-6">{children}</p>
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={onCancel}>Cancel</Button>
          <Button variant={undoable ? "primary" : "danger"} onClick={onConfirm}>{confirmLabel}</Button>
        </div>
      </div>
    </dialog>
  );
}
