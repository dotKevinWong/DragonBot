/** The field of the staff post (made by /suggest) that shows the status. */
export const STATUS_FIELD = "Status";

/** The staff post's footer, by which the bot finds the post again. */
export function staffPostFooter(suggestionId: string): string {
  return `ID: ${suggestionId}`;
}

/** A stored status as staff see it, in the dashboard's words: "approved" is "Approved". */
export function staffStatus(status: string): string {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

const AUTHOR_STATUS = new Map([
  ["pending", "Waiting for an answer"],
  ["rejected", "Not going ahead"],
  ["completed", "Done"],
]);

/** A stored status as the suggestion's author sees it. */
export function authorStatus(status: string): string {
  return AUTHOR_STATUS.get(status) ?? staffStatus(status);
}
