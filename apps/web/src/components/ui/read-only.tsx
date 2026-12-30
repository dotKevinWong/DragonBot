"use client";

import { createContext, useContext } from "react";

const ReadOnlyContext = createContext(false);

/** Whether the control is in a panel the viewer can't change. Only controls a disabled fieldset doesn't reach need it. */
export function useReadOnly(): boolean {
  return useContext(ReadOnlyContext);
}

/** Shows a panel with every control disabled. The browser disables the fieldset's inputs, selects and buttons itself. */
export function ReadOnlyPanel({ note, children }: { note: string; children: React.ReactNode }) {
  return (
    <ReadOnlyContext.Provider value={true}>
      <p className="mb-4 text-sm text-dc-text-muted">{note}</p>
      <fieldset disabled aria-label={note} className="min-w-0">{children}</fieldset>
    </ReadOnlyContext.Provider>
  );
}
