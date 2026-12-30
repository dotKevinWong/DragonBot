import { DANGER_BUTTON_CLASS, PRIMARY_BUTTON_CLASS, SECONDARY_BUTTON_CLASS, SUCCESS_BUTTON_CLASS } from "@/lib/form-classes";

const VARIANTS = {
  primary: PRIMARY_BUTTON_CLASS,
  secondary: SECONDARY_BUTTON_CLASS,
  success: SUCCESS_BUTTON_CLASS,
  danger: DANGER_BUTTON_CLASS,
};

/**
 * A filled button. `inactive` turns it off but keeps it focusable, which `disabled` doesn't: use it for
 * a button that turns off after a press (saving, paging), so the keyboard user's place isn't lost.
 */
export function Button({ variant = "primary", inactive, onClick, className = "", ...rest }: {
  variant?: keyof typeof VARIANTS;
  inactive?: boolean;
} & React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      {...rest}
      aria-disabled={inactive || undefined}
      onClick={inactive ? undefined : onClick}
      className={`${VARIANTS[variant]} ${className}`.trim()}
    />
  );
}
