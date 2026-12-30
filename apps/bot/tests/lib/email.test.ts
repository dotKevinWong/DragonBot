import { afterEach, describe, expect, it, vi } from "vitest";
import { EmailService } from "../../src/lib/email.js";
import { AppError, ErrorCode } from "../../src/types/errors.js";

// The real Resend client over a stubbed fetch, so the tests see the results the installed version returns.
function setup(respond: () => Promise<Response>) {
  const fetchMock = vi.fn(async (_url: string, _init: { body: string }) => respond());
  vi.stubGlobal("fetch", fetchMock);
  const service = new EmailService("re_test", "bot@example.com");
  return { fetchMock, service };
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

async function failureOf(promise: Promise<void>): Promise<AppError> {
  const err = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppError);
  return err as AppError;
}

afterEach(() => void vi.unstubAllGlobals());

describe("sendVerificationEmail", () => {
  it("sends the code to the address, with the server name escaped", async () => {
    const { service, fetchMock } = setup(async () => json(200, { id: "e1" }));
    await service.sendVerificationEmail("abc123@drexel.edu", "A1B2C3", "Cats & <Dogs>");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fetchMock.mock.calls[0]![1].body) as Record<string, string>;
    expect(body).toMatchObject({
      from: "bot@example.com",
      to: "abc123@drexel.edu",
      subject: "Your verification code for Cats  Dogs",
    });
    expect(body.html).toContain("A1B2C3");
    expect(body.html).toContain("Cats &amp; &lt;Dogs&gt;");
  });

  it("throws an AppError when the provider refuses the email, with the reason as its cause", async () => {
    const { service } = setup(async () =>
      json(429, { name: "daily_quota_exceeded", message: "You have reached your daily quota." }),
    );
    const err = await failureOf(service.sendVerificationEmail("abc123@drexel.edu", "A1B2C3", "Server"));
    expect(err.code).toBe(ErrorCode.EMAIL_SEND_FAILED);
    expect(err.message).toBe("We couldn't send the email. Please try again later.");
    expect((err.cause as Error).message).toBe("daily_quota_exceeded: You have reached your daily quota.");
  });

  it("throws the same error when the provider can't be reached", async () => {
    const { service } = setup(async () => {
      throw new TypeError("fetch failed");
    });
    const err = await failureOf(service.sendVerificationEmail("abc123@drexel.edu", "A1B2C3", "Server"));
    expect(err.code).toBe(ErrorCode.EMAIL_SEND_FAILED);
  });

  it("leaves addresses out of the cause", async () => {
    const { service } = setup(async () =>
      json(422, { name: "validation_error", message: "Can't send to abc123@drexel.edu, only to owner@example.com." }),
    );
    const err = await failureOf(service.sendVerificationEmail("abc123@drexel.edu", "A1B2C3", "Server"));
    expect((err.cause as Error).message).toBe("validation_error: Can't send to [address], only to [address]");
  });
});
