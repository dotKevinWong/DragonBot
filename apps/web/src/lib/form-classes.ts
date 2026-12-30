// Class strings the dashboard forms share. Keep each a whole literal string so
// Tailwind's source scan sees every class.

/** The label above a field (Discord's settings use sentence-case labels, not uppercase). */
export const FIELD_LABEL_CLASS = "block text-sm font-medium text-dc-text-primary mb-2";

/** A full-width text or number input. */
export const TEXT_INPUT_CLASS =
  "w-full px-3 py-2.5 bg-dc-input border border-dc-field-border rounded-lg text-dc-text-primary text-sm outline-none placeholder:text-dc-text-muted hover:border-dc-field-border-hover focus:border-dc-accent focus:ring-1 focus:ring-dc-accent transition-colors";

/** A full-width select. */
export const SELECT_CLASS =
  "w-full px-3 py-2.5 bg-dc-input border border-dc-field-border rounded-lg text-dc-text-primary text-sm outline-none hover:border-dc-field-border-hover focus:border-dc-accent focus:ring-1 focus:ring-dc-accent transition-colors cursor-pointer";

/** A multi-line textarea. */
export const TEXTAREA_CLASS =
  "w-full px-3 py-2.5 bg-dc-input border border-dc-field-border rounded-lg text-dc-text-primary text-sm outline-none placeholder:text-dc-text-muted hover:border-dc-field-border-hover focus:border-dc-accent focus:ring-1 focus:ring-dc-accent transition-colors resize-y min-h-24";

/** A small select in a list row. */
export const ROW_SELECT_CLASS =
  "h-7 bg-dc-input border border-dc-field-border rounded-md text-dc-text-primary text-xs outline-none hover:border-dc-field-border-hover focus:border-dc-accent focus:ring-1 focus:ring-dc-accent transition-colors cursor-pointer";

/** A full-width colour swatch input. */
export const COLOR_INPUT_CLASS = "w-full h-10 px-1 bg-dc-input border border-dc-field-border rounded-lg cursor-pointer";

/** Small help text under a field. */
export const FIELD_HINT_CLASS = "text-xs text-dc-text-muted mt-1.5";

/** Discord's primary (blurple) button. */
export const PRIMARY_BUTTON_CLASS =
  "inline-flex items-center justify-center gap-2 px-4 h-9 bg-dc-accent hover:bg-dc-accent-hover disabled:opacity-50 aria-disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors cursor-pointer disabled:cursor-not-allowed aria-disabled:cursor-not-allowed";

/** Discord's secondary (grey) button. */
export const SECONDARY_BUTTON_CLASS =
  "inline-flex items-center justify-center gap-2 px-4 h-9 bg-dc-raised hover:bg-dc-raised-hover disabled:opacity-50 aria-disabled:opacity-50 text-dc-text-primary text-sm font-medium rounded-lg transition-colors cursor-pointer disabled:cursor-not-allowed aria-disabled:cursor-not-allowed";

/** Discord's green button, for creating and saving. */
export const SUCCESS_BUTTON_CLASS =
  "inline-flex items-center justify-center gap-2 px-4 h-9 bg-dc-success-fill hover:bg-dc-success-fill-hover disabled:opacity-50 aria-disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors cursor-pointer disabled:cursor-not-allowed aria-disabled:cursor-not-allowed";

/** Discord's red button, for deleting. */
export const DANGER_BUTTON_CLASS =
  "inline-flex items-center justify-center gap-2 px-4 h-9 bg-dc-danger-fill hover:bg-dc-danger-fill-hover disabled:opacity-50 aria-disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors cursor-pointer disabled:cursor-not-allowed aria-disabled:cursor-not-allowed";

/** A small text or icon button in a list row. At least 24 by 24 px, the smallest size WCAG 2.2 allows. */
export const ROW_BUTTON_CLASS =
  "inline-flex items-center justify-center min-w-6 h-6 px-1 rounded text-xs text-dc-text-muted transition-colors cursor-pointer";
