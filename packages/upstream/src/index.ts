import { APP_SLUG } from "@repo/config/app";
import { Effect, Schedule, Schema } from "effect";

// Every request to a data provider goes through this module, so they all identify themselves
// the same way and share one retry policy.
const USER_AGENT = `${APP_SLUG}/0.1`;
const REQUEST_TIMEOUT_MS = 30_000;

export class UpstreamError extends Schema.TaggedError<UpstreamError>()("UpstreamError", {
  url: Schema.String,
  status: Schema.optional(Schema.Int),
  retryable: Schema.Boolean,
  cause: Schema.optional(Schema.Defect()),
}) {}

// Three more attempts, 0.5 s, 1 s, then 2 s apart, and only for failures worth retrying: a
// network failure or an error of the provider's. A provider that says the instance asks too
// much, 429, is not asked again: asking again is what it refuses.
const retrySchedule = Schedule.max([Schedule.exponential("500 millis"), Schedule.recurs(3)]).pipe(
  Schedule.setInputType<UpstreamError>(),
  Schedule.while(({ input }) => input.retryable),
);

class StatusError extends Error {
  constructor(readonly status: number) {
    super(`the provider answered ${status}`);
  }
}

/**
 * What a provider asks to be sent with a request, such as the key of an account in the header
 * it names. A key goes here and never in the address: an error keeps the address.
 */
export type RequestHeaders = Readonly<Record<string, string>>;

/** Fetches a document from a provider and reads its body, retrying network failures and 5xx answers. A 429 is not retried. */
const fetchBody = Effect.fn("fetchBody")(function* <Body>(
  url: string,
  read: (response: Response) => Promise<Body>,
  {
    retry = true,
    headers = {},
    body,
  }: { retry?: boolean; headers?: RequestHeaders; body?: string } = {},
) {
  // One step for the request and its body: the signal that stops the request, on a timeout or
  // when the run is interrupted, then stops the download too.
  const request = Effect.tryPromise({
    try: async (signal) => {
      const response = await fetch(url, {
        // A body is sent as JSON, to the providers whose query is written in one.
        ...(body === undefined
          ? { headers: { ...headers, "user-agent": USER_AGENT } }
          : {
              method: "POST",
              body,
              headers: { ...headers, "content-type": "application/json", "user-agent": USER_AGENT },
            }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
      });
      if (!response.ok) {
        // An error page is not read, and is not left open either.
        await response.body?.cancel().catch(() => {});
        throw new StatusError(response.status);
      }
      return await read(response);
    },
    catch: (cause) =>
      cause instanceof StatusError
        ? new UpstreamError({
            url,
            status: cause.status,
            retryable: cause.status >= 500,
          })
        : // A file that is too large stays too large: asking again would only download it again.
          new UpstreamError({ url, retryable: !(cause instanceof TooLargeError), cause }),
  });

  return yield* retry ? request.pipe(Effect.retry(retrySchedule)) : request;
});

class TooLargeError extends Error {}

/** Reads a body up to a size, and stops the download when the body turns out to be larger. */
async function readUpTo(response: Response, maxBytes: number) {
  // Stopping the download is a courtesy. Whether it works or not, the file is too large.
  const tooLarge = async () => {
    await response.body?.cancel().catch(() => {});
    return new TooLargeError(`the file is larger than ${maxBytes} bytes`);
  };
  // The announced size is that of the body as it travels. It says how large the body is only
  // when the body is not compressed on the way.
  const announced = Number(response.headers.get("content-length"));
  if (!response.headers.get("content-encoding") && announced > maxBytes) throw await tooLarge();

  const parts: Uint8Array[] = [];
  let size = 0;
  if (response.body) {
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel().catch(() => {});
        throw await tooLarge();
      }
      parts.push(value);
    }
  }

  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.byteLength;
  }
  return bytes;
}

// What a text answer may weigh at most. The largest one read today is a megabyte.
const MAX_TEXT_BYTES = 32 * 1024 * 1024;

const readText = async (response: Response) =>
  new TextDecoder().decode(await readUpTo(response, MAX_TEXT_BYTES));

/** Fetches a text document from a provider. */
export const fetchText = (url: string, headers?: RequestHeaders) =>
  fetchBody(url, readText, { headers });

/**
 * Fetches a file from a provider as it is, for the formats that are not text. The caller says
 * how large the file may be, so that a provider cannot fill the memory with one answer.
 */
export const fetchBytes = (url: string, maxBytes: number, headers?: RequestHeaders) =>
  fetchBody(url, (response) => readUpTo(response, maxBytes), { headers });

/**
 * A range of a file's bytes, as a bucket serves them: from `offset`, `size` bytes, and the size
 * of the whole file, read from the `Content-Range` the answer carries. A server that ignores the
 * range answers the whole file, which is refused past `size`: a reader asks for the pieces it
 * needs, never for a file whole. Decision 058.
 */
export const fetchRange = (url: string, offset: number, size: number) =>
  fetchBody(
    url,
    async (response) => {
      const bytes = await readUpTo(response, size);
      // "bytes 0-23/310212": the number after the slash is the file's size.
      const total = Number(/\/(\d+)$/.exec(response.headers.get("content-range") ?? "")?.[1]);
      return {
        bytes,
        total: Number.isFinite(total) && total > 0 ? total : null,
        // The version of the file these bytes belong to, as the server names it.
        etag: response.headers.get("etag"),
      };
    },
    { headers: { range: `bytes=${offset}-${offset + size - 1}` } },
  );

const parseJson = (url: string, text: string) =>
  Effect.try({
    try: (): unknown => JSON.parse(text),
    catch: (cause) => new UpstreamError({ url, retryable: false, cause }),
  });

/** Fetches a JSON document from a provider. The caller validates its shape. */
export const fetchJson = Effect.fn("fetchJson")(function* (url: string, headers?: RequestHeaders) {
  return yield* parseJson(url, yield* fetchText(url, headers));
});

/**
 * Sends a query written in JSON to a provider and reads its JSON answer. For the providers that
 * take their query as the body of a POST: it asks for something and changes nothing, so it is
 * retried as a GET is.
 */
export const postJson = Effect.fn("postJson")(function* (url: string, query: unknown) {
  return yield* parseJson(url, yield* fetchBody(url, readText, { body: JSON.stringify(query) }));
});

/**
 * Fetches a JSON document with a single request. For a shared public server that asks its
 * callers to wait half a minute after a refusal: the caller's next scheduled run asks again.
 */
export const fetchJsonOnce = Effect.fn("fetchJsonOnce")(function* (
  url: string,
  headers?: RequestHeaders,
) {
  return yield* parseJson(url, yield* fetchBody(url, readText, { retry: false, headers }));
});
