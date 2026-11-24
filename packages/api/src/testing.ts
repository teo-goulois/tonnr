import type { AppleRevocation, AppleTokens, CodeRevocation } from "@repo/auth/apple-revocation";
import { createVerification } from "@repo/auth/verification";
import type { Database } from "@repo/db";
import { testMailer } from "@repo/mail/testing";
import { UpstreamError } from "@repo/upstream";
import { Effect } from "effect";

import { createIdeas } from "./ideas";
import { createPlaces } from "./places";
import { createWebcams } from "./webcams";

// For the tests of the API and of a program that serves it: forecasts and places with a function
// in place of the provider, and mail kept in memory. No test asks a provider anything.
export { testForecasts } from "@repo/conditions/forecasts/testing";
// For push: a pair of keys as an instance holds one, and the two keys a browser gives when it
// subscribes. No test asks a push service.
export { makeVapidKeys } from "@repo/push";
export { testReceiver } from "@repo/push/testing";

const SETTINGS = {
  BETTER_AUTH_URL: "http://localhost:3000",
  BETTER_AUTH_SECRET: "made-up-for-these-tests-and-long-enough",
  CORS_ORIGIN: "http://localhost:3001",
};

type Mailing = {
  // False for an instance that sends no mail.
  on?: boolean;
  // A provider that takes no mail.
  failing?: boolean;
  dailyLimit?: number;
  settings?: Partial<typeof SETTINGS>;
};

/**
 * What sends the mail that checks an address, in a test. `sent` gives the mails that left, and
 * the link in the last of them.
 */
export function testVerification(db: Database, mailing: Mailing = {}) {
  const { on = true, failing = false, dailyLimit, settings } = mailing;
  const out = on ? testMailer({ failing }) : null;
  const verification = createVerification(
    { ...SETTINGS, ...settings },
    db,
    out?.mailer ?? null,
    dailyLimit,
  );
  const sent = () => out?.sent() ?? [];
  return {
    verification,
    sent,
    // The link of the last mail, as the account would follow it.
    link: () => /https?:\/\/\S+/.exec(sent().at(-1)?.text ?? "")?.[0] ?? null,
  };
}

/**
 * What revokes an account's tokens at Apple's, in a test, which asks Apple nothing: `asked` gives
 * the tokens it was given, `codes` the codes of an app with what came with them, and `answers`
 * what it says of the next tokens. `code` is what it says of a code.
 */
export function testApple(
  answer: "revoked" | "failed" = "revoked",
  code: CodeRevocation = { outcome: "revoked" },
) {
  const asked: AppleTokens[] = [];
  const codes: { code: string; bundle: string; appleUsers: readonly string[] }[] = [];
  let next = answer;
  const apple: AppleRevocation = {
    revoke: async (tokens) => {
      asked.push(tokens);
      return next;
    },
    revokeCode: async (given, app) => {
      codes.push({ code: given, ...app });
      return code;
    },
  };
  return {
    apple,
    asked,
    codes,
    answers: (said: "revoked" | "failed") => {
      next = said;
    },
  };
}

/** What sends the ideas of the landing, in a test. `sent` gives the mails that left. */
export function testIdeas(db: Database, mailing: Omit<Mailing, "settings"> = {}) {
  const { on = true, failing = false, dailyLimit } = mailing;
  const out = on ? testMailer({ failing }) : null;
  return {
    ideas: createIdeas(db, out?.mailer ?? null, dailyLimit),
    sent: () => out?.sent() ?? [],
  };
}

/**
 * The search of places, in a test. What the service answers is given, as a document or as the
 * status it refuses with, and `asked` gives the addresses it was asked. The clock is the test's
 * to set, with `at`.
 */
export function testPlaces(answer: unknown = { features: [] }, startsAt = Date.now()) {
  const asked: string[] = [];
  let next = answer;
  let now = startsAt;
  const places = createPlaces(
    { PLACES_URL: "https://places.example.org" },
    (address) => {
      asked.push(address);
      return typeof next === "number"
        ? Effect.fail(new UpstreamError({ url: address, status: next, retryable: false }))
        : Effect.succeed(next);
    },
    () => now,
  );
  return {
    places,
    asked,
    answers: (document: unknown) => {
      next = document;
    },
    at: (time: number) => {
      now = time;
    },
  };
}

/**
 * Nearby webcams (Windy Webcams API v3) in a test, asking no external service. Pass `null` for
 * `apiKey` to simulate an instance without a Windy key.
 */
export function testWebcams(
  answer: unknown = { webcams: [] },
  options: { apiKey?: string | null; startsAt?: number } = {},
) {
  const asked: { url: string; headers?: Readonly<Record<string, string>> }[] = [];
  let next = answer;
  let now = options.startsAt ?? Date.now();
  const webcams = createWebcams(
    {
      WINDY_WEBCAMS_API_KEY:
        options.apiKey === null ? undefined : (options.apiKey ?? "test-windy-key"),
    },
    (url, headers) => {
      asked.push({ url, headers });
      return typeof next === "number"
        ? Effect.fail(new UpstreamError({ url, status: next, retryable: false }))
        : Effect.succeed(next);
    },
    () => now,
  );
  return {
    webcams,
    asked,
    answers: (document: unknown) => {
      next = document;
    },
    at: (time: number) => {
      now = time;
    },
  };
}
