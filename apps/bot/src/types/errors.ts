export enum ErrorCode {
  // Verification
  VERIFICATION_EXPIRED = "VERIFICATION_EXPIRED",
  INVALID_EMAIL_DOMAIN = "INVALID_EMAIL_DOMAIN",
  ALREADY_VERIFIED = "ALREADY_VERIFIED",
  EMAIL_SEND_FAILED = "EMAIL_SEND_FAILED",

  // Profile
  PROFILE_DISABLED = "PROFILE_DISABLED",
  PROFILE_NOT_FOUND = "PROFILE_NOT_FOUND",

  // Suggestions
  SUGGESTIONS_DISABLED = "SUGGESTIONS_DISABLED",

  // Reports to moderators
  REPORTS_DISABLED = "REPORTS_DISABLED",
  ALREADY_REPORTED = "ALREADY_REPORTED",

  // Permissions
  ADMIN_NOT_FOUND = "ADMIN_NOT_FOUND",

  // General
  RATE_LIMITED = "RATE_LIMITED",
  NOT_FOUND = "NOT_FOUND",
  VALIDATION_ERROR = "VALIDATION_ERROR",
}

export class AppError extends Error {
  constructor(
    public code: ErrorCode,
    message: string,
    /** `cause` holds the underlying failure for the log. Only `message` is shown to the user. */
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "AppError";
  }
}
