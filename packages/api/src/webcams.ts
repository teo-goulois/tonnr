import {
  classifyWebcamUrl,
  haversineKm,
  isSafeHttpsUrl,
  normalizeWebcamUrl,
  WEBCAM_MAX_RESULTS,
  WEBCAM_RADIUS_KM,
  type WebcamMode,
  type WebcamProvider,
} from "@repo/config/webcams";
import { fetchJsonOnce, type RequestHeaders, type UpstreamError } from "@repo/upstream";
import { Effect, Result } from "effect";
import { z } from "zod";

import type { Bbox } from "./bbox";
import { hasControlCharacter } from "./text";

// Surf webcams aggregated from Windy Webcams API v3 (optional key) and Tonnr's own curated
// catalogue. Windy requests are cached in memory for 8 minutes (under the 10-minute Free Tier
// token lifetime) and gracefully degrade to empty when the key is unset or Windy is down.
// Decision 082.

const WINDY_API = "https://api.windy.com/webcams/api/v3/webcams";
const MINUTE_MS = 60 * 1000;
// Under Windy's 10-minute free-tier URL token expiry so embeds and thumbnails stay fresh.
const KEPT_MS = 8 * MINUTE_MS;
const KEPT_ANSWERS = 500;
// Coordinates of active webcams in a viewport do not carry short-lived player tokens, so they can
// stay cached longer and share snapped bounding-box tiles across nearby pans.
const AREA_KEPT_MS = 30 * MINUTE_MS;
const AREA_KEPT_ANSWERS = 400;
const AREA_PAGE_LIMIT = 50;
const AREA_MAX_PAGES = 3;
const AREA_MAX_LAT_SPAN = 5;
const AREA_MAX_LON_SPAN = 8;
const REST_MS = 30 * 1000;
const AT_ONCE = 6;
const ALL_REQUESTS_PER_MINUTE = 120;
const WINDY_LIMIT = 10;

export type WebcamPoint = {
  latitude: number;
  longitude: number;
};

export type PlaceWebcam = {
  id: string;
  name: string;
  provider: WebcamProvider;
  mode: WebcamMode;
  embedUrl: string | null;
  pageUrl: string;
  // Original upstream webcam webpage when an aggregator (e.g. Windy) exposes it, such as GoSurf.
  sourceUrl: string | null;
  sourceName: string | null;
  thumbnailUrl: string | null;
  live: boolean;
  attribution: string;
  distanceKm: number | null;
  // True when a curated webcam is directly attached to this break.
  direct: boolean;
};

export type NearbyWebcamsResult = {
  webcams: PlaceWebcam[];
  // True when Windy was configured and could not be reached right now.
  windyUnavailable: boolean;
};

const playerFieldSchema = z.union([
  z.string().trim().min(1),
  z.object({
    available: z.boolean().optional(),
    embed: z.string().trim().min(1).optional(),
  }),
]);

const windyWebcamSchema = z.object({
  webcamId: z.union([z.string(), z.number()]).optional(),
  id: z.union([z.string(), z.number()]).optional(),
  title: z.string().trim().min(1),
  status: z.string().optional(),
  location: z
    .object({
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
    })
    .optional(),
  player: z
    .object({
      live: playerFieldSchema.optional(),
      day: playerFieldSchema.optional(),
    })
    .optional(),
  urls: z
    .object({
      detail: z.string().trim().min(1).optional(),
      provider: z.string().trim().min(1).optional(),
    })
    .optional(),
  images: z
    .object({
      current: z
        .object({
          preview: z.string().trim().min(1).optional(),
          thumbnail: z.string().trim().min(1).optional(),
        })
        .optional(),
    })
    .optional(),
});

const windyResponseSchema = z.object({
  webcams: z.array(z.unknown()),
});

function extractPlayerUrl(field: z.infer<typeof playerFieldSchema> | undefined): string | null {
  if (!field) return null;
  if (typeof field === "string") return isSafeHttpsUrl(field) ? field : null;
  if (field.available === false) return null;
  if (field.embed && isSafeHttpsUrl(field.embed)) return field.embed;
  return null;
}

const roundKm = (km: number) => Math.round(km * 10) / 10;

/**
 * Parses a Windy Webcams API v3 response into normalized `PlaceWebcam` entries sorted by distance.
 * Ignores inactive webcams or entries without a safe HTTPS URL.
 */
export function readWindyWebcams(
  document: unknown,
  origin: { latitude: number; longitude: number },
  limit = WINDY_LIMIT,
): PlaceWebcam[] | null {
  const parsed = windyResponseSchema.safeParse(document);
  if (!parsed.success) return null;

  const items: PlaceWebcam[] = [];
  for (const raw of parsed.data.webcams) {
    const entry = windyWebcamSchema.safeParse(raw);
    if (!entry.success) continue;
    const cam = entry.data;
    if (cam.status && cam.status.toLowerCase() !== "active") continue;
    if (hasControlCharacter(cam.title)) continue;

    const rawId = cam.webcamId ?? cam.id;
    if (rawId === undefined) continue;
    const id = `windy:${String(rawId)}`;

    const liveEmbed = extractPlayerUrl(cam.player?.live);
    const dayEmbed = extractPlayerUrl(cam.player?.day);
    const embedUrl = liveEmbed ?? dayEmbed;
    const detailUrl = cam.urls?.detail && isSafeHttpsUrl(cam.urls.detail) ? cam.urls.detail : null;
    const pageUrl = detailUrl ?? `https://www.windy.com/webcams/${String(rawId)}`;
    if (!isSafeHttpsUrl(pageUrl)) continue;

    const rawSource =
      cam.urls?.provider && isSafeHttpsUrl(cam.urls.provider) ? cam.urls.provider : null;
    const classifiedSource = rawSource ? classifyWebcamUrl(rawSource) : null;
    const hasDistinctSource = classifiedSource !== null && classifiedSource.provider !== "windy";
    const sourceUrl = hasDistinctSource ? classifiedSource.pageUrl : null;
    const sourceName = hasDistinctSource ? classifiedSource.attribution : null;

    const preview = cam.images?.current?.preview ?? cam.images?.current?.thumbnail;
    const thumbnailUrl = preview && isSafeHttpsUrl(preview) ? preview : null;

    const distanceKm = cam.location
      ? roundKm(
          haversineKm(
            origin.latitude,
            origin.longitude,
            cam.location.latitude,
            cam.location.longitude,
          ),
        )
      : null;

    items.push({
      id,
      name: cam.title,
      provider: "windy",
      mode: embedUrl ? "embed" : "link",
      embedUrl,
      pageUrl,
      sourceUrl,
      sourceName,
      thumbnailUrl,
      live: liveEmbed !== null,
      attribution: "Windy.com",
      distanceKm,
      direct: false,
    });
  }

  items.sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));
  return items.slice(0, limit);
}

/**
 * Merges curated webcams (direct break matches first, then nearby curated) with automatic nearby
 * webcams (Windy), deduplicating by normalized page/embed URL and capping the result count.
 */
export function mergeWebcams(
  curated: readonly PlaceWebcam[],
  automatic: readonly PlaceWebcam[],
  limit = WEBCAM_MAX_RESULTS,
): PlaceWebcam[] {
  const seen = new Set<string>();
  const out: PlaceWebcam[] = [];

  const add = (item: PlaceWebcam) => {
    if (out.length >= limit) return;
    const pageKey = normalizeWebcamUrl(item.pageUrl);
    const embedKey = item.embedUrl ? normalizeWebcamUrl(item.embedUrl) : null;
    if (seen.has(pageKey) || (embedKey && seen.has(embedKey))) return;
    seen.add(pageKey);
    if (embedKey) seen.add(embedKey);
    out.push(item);
  };

  // Curated order: direct break webcams first (embed before link), then nearby curated by distance.
  const sortedCurated = [...curated].sort((a, b) => {
    if (a.direct !== b.direct) return a.direct ? -1 : 1;
    if (a.mode !== b.mode) return a.mode === "embed" ? -1 : 1;
    return (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity);
  });
  for (const item of sortedCurated) add(item);

  // Automatic webcams next: live embeds first among close matches, then by distance.
  const sortedAuto = [...automatic].sort((a, b) => {
    if (a.mode !== b.mode) return a.mode === "embed" ? -1 : 1;
    return (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity);
  });
  for (const item of sortedAuto) add(item);

  return out;
}

const windyAreaEntrySchema = z.object({
  status: z.string().optional(),
  location: z
    .object({
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
    })
    .optional(),
});

const windyAreaResponseSchema = z.object({
  total: z.number().int().nonnegative().optional(),
  webcams: z.array(z.unknown()),
});

/** Extracts coordinates of active webcams from a Windy Webcams API v3 bbox response. */
export function readWindyAreaPoints(
  document: unknown,
): { points: WebcamPoint[]; total: number } | null {
  const parsed = windyAreaResponseSchema.safeParse(document);
  if (!parsed.success) return null;
  const points: WebcamPoint[] = [];
  for (const raw of parsed.data.webcams) {
    const entry = windyAreaEntrySchema.safeParse(raw);
    if (!entry.success) continue;
    if (entry.data.status && entry.data.status.toLowerCase() !== "active") continue;
    if (!entry.data.location) continue;
    points.push({
      latitude: entry.data.location.latitude,
      longitude: entry.data.location.longitude,
    });
  }
  return { points, total: parsed.data.total ?? points.length };
}

const rounded = (degrees: number) => Math.round(degrees * 100) / 100;
const snapFloor = (degrees: number, min: number) => Math.max(min, Math.floor(degrees * 2) / 2);
const snapCeil = (degrees: number, max: number) => Math.min(max, Math.ceil(degrees * 2) / 2);

function windyUrlOf(latitude: number, longitude: number, radiusKm: number): string {
  const url = new URL(WINDY_API);
  url.searchParams.set(
    "nearby",
    `${rounded(latitude)},${rounded(longitude)},${Math.round(radiusKm)}`,
  );
  url.searchParams.set("limit", String(WINDY_LIMIT));
  url.searchParams.set("include", "location,player,urls,images");
  return url.toString();
}

function windyAreaUrlOf(bbox: Bbox, offset: number): string {
  const [west, south, east, north] = bbox;
  const url = new URL(WINDY_API);
  // Windy API v3 takes bbox as northLat,eastLon,southLat,westLon.
  url.searchParams.set("bbox", `${north},${east},${south},${west}`);
  url.searchParams.set("limit", String(AREA_PAGE_LIMIT));
  if (offset > 0) url.searchParams.set("offset", String(offset));
  url.searchParams.set("include", "location");
  return url.toString();
}

type Ask = (url: string, headers?: RequestHeaders) => Effect.Effect<unknown, UpstreamError>;

/**
 * Fetches nearby webcams from Windy Webcams API v3 when `WINDY_WEBCAMS_API_KEY` is configured.
 * Caches answers in memory for 8 minutes and backs off on upstream failures so a missing key or
 * Windy outage never breaks a place's panel.
 */
export function createWebcams(
  settings: { WINDY_WEBCAMS_API_KEY?: string | undefined },
  ask: Ask = fetchJsonOnce,
  clock: () => number = () => performance.now(),
) {
  const apiKey = settings.WINDY_WEBCAMS_API_KEY?.trim() || undefined;
  const kept = new Map<string, { webcams: PlaceWebcam[]; until: number }>();
  const keptArea = new Map<string, { points: WebcamPoint[]; until: number }>();
  let minute = 0;
  let asked = 0;
  let waiting = 0;
  let restUntil = 0;

  const canAsk = (now: number) => {
    const current = Math.floor(now / MINUTE_MS);
    if (current > minute) {
      minute = current;
      asked = 0;
    }
    return restUntil <= now && waiting < AT_ONCE && asked < ALL_REQUESTS_PER_MINUTE;
  };

  const askWindy = Effect.fn("askWindy")(function* (url: string) {
    if (!apiKey) return null;
    asked += 1;
    waiting += 1;
    const answered = yield* Effect.result(ask(url, { "x-windy-api-key": apiKey })).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          waiting -= 1;
        }),
      ),
    );
    if (Result.isFailure(answered)) {
      if (answered.failure.status !== 400) {
        restUntil = Math.max(restUntil, clock() + REST_MS);
      }
      return null;
    }
    return answered.success;
  });

  const nearby = Effect.fn("nearbyWebcams")(function* (
    latitude: number,
    longitude: number,
    radiusKm = WEBCAM_RADIUS_KM,
  ): Effect.fn.Return<NearbyWebcamsResult> {
    if (!apiKey) return { webcams: [], windyUnavailable: false };

    const now = clock();
    const url = windyUrlOf(latitude, longitude, radiusKm);
    const cached = kept.get(url);
    if (cached && cached.until > now) {
      return { webcams: cached.webcams, windyUnavailable: false };
    }

    if (!canAsk(now)) {
      return { webcams: [], windyUnavailable: true };
    }

    const body = yield* askWindy(url);
    if (body === null) {
      return { webcams: [], windyUnavailable: true };
    }

    const webcams = readWindyWebcams(body, { latitude, longitude }, WINDY_LIMIT);
    if (!webcams) {
      restUntil = Math.max(restUntil, clock() + REST_MS);
      return { webcams: [], windyUnavailable: true };
    }

    kept.delete(url);
    kept.set(url, { webcams, until: clock() + KEPT_MS });
    for (const oldest of kept.keys()) {
      if (kept.size <= KEPT_ANSWERS) break;
      kept.delete(oldest);
    }
    return { webcams, windyUnavailable: false };
  });

  const inArea = Effect.fn("areaWebcams")(function* (bbox: Bbox): Effect.fn.Return<WebcamPoint[]> {
    if (!apiKey) return [];
    const [west, south, east, north] = bbox;
    // Skip continent-wide views and antimeridian-wrapping boxes so Windy quota stays low.
    if (east < west || north - south > AREA_MAX_LAT_SPAN || east - west > AREA_MAX_LON_SPAN) {
      return [];
    }

    const snapped: Bbox = [
      snapFloor(west, -180),
      snapFloor(south, -90),
      snapCeil(east, 180),
      snapCeil(north, 90),
    ];
    const key = snapped.join(",");
    const now = clock();
    const cached = keptArea.get(key);
    if (cached && cached.until > now) return cached.points;

    if (!canAsk(now)) return [];

    const points: WebcamPoint[] = [];
    for (let page = 0; page < AREA_MAX_PAGES; page += 1) {
      if (page > 0 && !canAsk(clock())) break;
      const body = yield* askWindy(windyAreaUrlOf(snapped, page * AREA_PAGE_LIMIT));
      if (body === null) {
        if (page === 0) return [];
        break;
      }
      const read = readWindyAreaPoints(body);
      if (!read) {
        restUntil = Math.max(restUntil, clock() + REST_MS);
        if (page === 0) return [];
        break;
      }
      points.push(...read.points);
      if ((page + 1) * AREA_PAGE_LIMIT >= read.total || read.points.length === 0) break;
    }

    keptArea.delete(key);
    keptArea.set(key, { points, until: clock() + AREA_KEPT_MS });
    for (const oldest of keptArea.keys()) {
      if (keptArea.size <= AREA_KEPT_ANSWERS) break;
      keptArea.delete(oldest);
    }
    return points;
  });

  return {
    configured: apiKey !== undefined,
    nearby,
    inArea,
  };
}

export type Webcams = ReturnType<typeof createWebcams>;
