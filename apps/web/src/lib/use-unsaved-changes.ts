import { useEffect } from "react";
import { guardLeaving, setUnsavedChanges } from "@/lib/unsaved-changes";

/** While `dirty`, asks before the user leaves this page. */
export function useUnsavedChanges(dirty: boolean): void {
  useEffect(() => {
    if (!dirty) return;
    setUnsavedChanges(true);
    const stop = guardLeaving();
    return () => {
      stop();
      setUnsavedChanges(false);
    };
  }, [dirty]);
}
