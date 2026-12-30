import { afterAll, vi } from "vitest";

// Shared files run in one worker without isolation, so undo what a file may leave behind for the next one.
// Globals or prototypes a test changes by hand are not covered: the test must restore those itself.
afterAll(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
