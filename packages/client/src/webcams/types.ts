import type { AppRouterClient } from "@repo/api/routers/index";
import { haversineKm, WEBCAM_MAP_RADIUS_KM, type WebcamProvider } from "@repo/config/webcams";

// Shared webcam types and presentation helpers for both web and mobile apps: decision 082.

export type PlaceWebcamsAnswer = Awaited<ReturnType<AppRouterClient["v1"]["webcams"]["forPlace"]>>;
export type PlaceWebcam = PlaceWebcamsAnswer["webcams"][number];
export type AreaWebcamsAnswer = Awaited<ReturnType<AppRouterClient["v1"]["webcams"]["inArea"]>>;

export type WebcamCoverage = {
  breakIds: ReadonlySet<string>;
  points: readonly { latitude: number; longitude: number }[];
};

/** Indexes a viewport's webcam coverage for fast per-break and per-spot checks on the map. */
export function buildWebcamCoverage(answer: AreaWebcamsAnswer | undefined): WebcamCoverage | null {
  if (!answer || (answer.breakIds.length === 0 && answer.points.length === 0)) return null;
  return {
    breakIds: new Set(answer.breakIds),
    points: answer.points,
  };
}

// Fast degree pre-filter before haversine distance (~1.1 km latitude, generous longitude span).
const LAT_PREFILTER = 0.01;
const LON_PREFILTER = 0.02;

/**
 * Whether a surf break or private spot has a direct curated webcam or an active webcam within
 * `WEBCAM_MAP_RADIUS_KM` inside the loaded map area.
 */
export function hasWebcamNearby(
  place: { id?: string; breakId?: string | null; latitude: number; longitude: number },
  coverage: WebcamCoverage | null,
): boolean {
  if (!coverage) return false;
  if (place.id && coverage.breakIds.has(place.id)) return true;
  if (place.breakId && coverage.breakIds.has(place.breakId)) return true;
  for (const point of coverage.points) {
    if (
      Math.abs(place.latitude - point.latitude) > LAT_PREFILTER ||
      Math.abs(place.longitude - point.longitude) > LON_PREFILTER
    ) {
      continue;
    }
    if (
      haversineKm(place.latitude, place.longitude, point.latitude, point.longitude) <=
      WEBCAM_MAP_RADIUS_KM
    ) {
      return true;
    }
  }
  return false;
}

/** Splits a place's webcams into embeddable players and external-link entries. */
export function partitionWebcams(webcams: readonly PlaceWebcam[]) {
  const embeds: PlaceWebcam[] = [];
  const links: PlaceWebcam[] = [];
  for (const cam of webcams) {
    if (cam.mode === "embed" && cam.embedUrl) embeds.push(cam);
    else links.push(cam);
  }
  return { embeds, links };
}

/** Human-readable provider label when an entry has no custom attribution. */
export function providerLabel(provider: WebcamProvider): string {
  switch (provider) {
    case "windy":
      return "Windy.com";
    case "youtube":
      return "YouTube";
    case "skaping":
      return "Skaping";
    case "vision_environnement":
      return "Vision-Environnement";
    case "gosurf":
      return "GoSurf";
    case "viewsurf":
      return "Viewsurf";
    case "surfline":
      return "Surfline";
    case "custom":
      return "Webcam";
  }
}
