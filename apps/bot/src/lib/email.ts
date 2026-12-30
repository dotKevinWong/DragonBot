import { Resend } from "resend";
import { AppError, ErrorCode } from "../types/errors.js";

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/** Provider messages can quote an address, and the cause is logged. */
function withoutAddresses(message: string): string {
  return message.replace(/[^\s"'<>]+@[^\s"'<>,]+/g, "[address]");
}

export class EmailService {
  private client: Resend;
  private fromEmail: string;

  constructor(apiKey: string, fromEmail: string) {
    this.client = new Resend(apiKey);
    this.fromEmail = fromEmail;
  }

  /** Throws an AppError when the email was not accepted for sending: Resend returns its failures instead of throwing. */
  async sendVerificationEmail(to: string, code: string, guildName: string): Promise<void> {
    const safeGuildName = escapeHtml(guildName);
    const safeCode = escapeHtml(code);

    const { error } = await this.client.emails.send({
      from: this.fromEmail,
      to,
      subject: `Your verification code for ${guildName.replace(/[^\w\s-]/g, "").slice(0, 50)}`,
      html: `
        <h2>Email Verification</h2>
        <p>Your verification code for <strong>${safeGuildName}</strong> is:</p>
        <h1 style="font-size: 32px; letter-spacing: 4px; font-family: monospace;">${safeCode}</h1>
        <p>This code expires in 30 minutes.</p>
        <p>Use the <code>/verify code</code> command in Discord to complete verification.</p>
      `,
    });
    if (error) {
      throw new AppError(ErrorCode.EMAIL_SEND_FAILED, "We couldn't send the email. Please try again later.", {
        cause: new Error(`${error.name}: ${withoutAddresses(error.message)}`),
      });
    }
  }
}
