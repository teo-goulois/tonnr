// Surf webcams aggregated around breaks and spots: curated entries (authorized embeds and
// external links such as GoSurf) alongside Windy Webcams API v3. Decision 082.

export const WEBCAM_PROVIDERS = [
  "windy",
  "youtube",
  "skaping",
  "vision_environnement",
  "gosurf",
  "viewsurf",
  "surfline",
  "custom",
] as const;
export type WebcamProvider = (typeof WEBCAM_PROVIDERS)[number];

/**
 * How a webcam is shown: `embed` renders an authorized player in an iframe/WebView; `link` opens
 * the provider's own webpage without framing its stream (e.g. GoSurf, Viewsurf).
 */
export const WEBCAM_MODES = ["embed", "link"] as const;
export type WebcamMode = (typeof WEBCAM_MODES)[number];

export const WEBCAM_STATUSES = ["active", "hidden"] as const;
export type WebcamStatus = (typeof WEBCAM_STATUSES)[number];

/** Default search radius in kilometres for automatic nearby webcams (Windy). */
export const WEBCAM_RADIUS_KM = 10;
/** Radius in kilometres for matching curated webcams that are not directly tied to a break. */
export const WEBCAM_CURATED_RADIUS_KM = 5;
/** Radius in kilometres for flagging a surf break or spot on the map with a webcam badge. */
export const WEBCAM_MAP_RADIUS_KM = 0.65;
/** Most webcams returned for one place. */
export const WEBCAM_MAX_RESULTS = 8;

const MAX_URL_LENGTH = 2048;
const YOUTUBE_VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/;

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/**
 * Providers whose public terms forbid unauthorized framing/hotlinking of their pages or streams.
 * Entries under these providers stay external links (`mode: "link"`).
 */
export const LINK_ONLY_PROVIDERS: ReadonlySet<WebcamProvider> = new Set([
  "gosurf",
  "viewsurf",
  "surfline",
]);

/** Whether a string is a clean HTTPS URL with no credentials or control characters. */
export function isSafeHttpsUrl(value: string): boolean {
  if (hasControlChar(value)) return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_URL_LENGTH) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password) return false;
    if (!parsed.hostname || !parsed.hostname.includes(".")) return false;
    return true;
  } catch {
    return false;
  }
}

/** Normalized key for deduplicating webcams pointing to the same page or stream. */
export function normalizeWebcamUrl(value: string): string {
  try {
    const parsed = new URL(value.trim());
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    const path = parsed.pathname.replace(/\/+$/, "");
    return `${host}${path}${parsed.search}`;
  } catch {
    return value.trim().toLowerCase();
  }
}

export type ClassifiedWebcam = {
  provider: WebcamProvider;
  mode: WebcamMode;
  pageUrl: string;
  embedUrl: string | null;
  attribution: string;
};

function matchesHost(hostname: string, domain: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === domain || lower.endsWith(`.${domain}`);
}

function youtubeEmbedOf(parsed: URL): { pageUrl: string; embedUrl: string } | null {
  const host = parsed.hostname.toLowerCase();
  const segments = parsed.pathname.split("/").filter(Boolean);

  // youtu.be/<videoId>
  if (matchesHost(host, "youtu.be")) {
    const id = segments[0];
    if (id && YOUTUBE_VIDEO_ID.test(id)) {
      return {
        pageUrl: `https://www.youtube.com/watch?v=${id}`,
        embedUrl: `https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1`,
      };
    }
    return null;
  }

  if (!matchesHost(host, "youtube.com") && !matchesHost(host, "youtube-nocookie.com")) {
    return null;
  }

  // /embed/live_stream?channel=UC...
  if (segments[0] === "embed" && segments[1] === "live_stream") {
    const channel = parsed.searchParams.get("channel");
    if (channel && YOUTUBE_CHANNEL_ID.test(channel)) {
      return {
        pageUrl: `https://www.youtube.com/channel/${channel}/live`,
        embedUrl: `https://www.youtube-nocookie.com/embed/live_stream?channel=${channel}&rel=0&modestbranding=1`,
      };
    }
    return null;
  }

  // /channel/UC... or /channel/UC.../live
  if (segments[0] === "channel" && segments[1] && YOUTUBE_CHANNEL_ID.test(segments[1])) {
    const channel = segments[1];
    return {
      pageUrl: `https://www.youtube.com/channel/${channel}/live`,
      embedUrl: `https://www.youtube-nocookie.com/embed/live_stream?channel=${channel}&rel=0&modestbranding=1`,
    };
  }

  // /watch?v=<id>
  const queryId = parsed.searchParams.get("v");
  if (queryId && YOUTUBE_VIDEO_ID.test(queryId)) {
    return {
      pageUrl: `https://www.youtube.com/watch?v=${queryId}`,
      embedUrl: `https://www.youtube-nocookie.com/embed/${queryId}?rel=0&modestbranding=1`,
    };
  }

  // /embed/<id> or /live/<id>
  if (
    (segments[0] === "embed" || segments[0] === "live") &&
    segments[1] &&
    YOUTUBE_VIDEO_ID.test(segments[1])
  ) {
    const id = segments[1];
    return {
      pageUrl: `https://www.youtube.com/watch?v=${id}`,
      embedUrl: `https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1`,
    };
  }

  return null;
}

/**
 * Classifies an HTTPS webcam URL into its provider, default display mode (`embed` vs `link`),
 * canonical page URL, safe embed URL (when applicable), and default attribution.
 * Returns null if the URL is not a safe HTTPS address.
 */
export function classifyWebcamUrl(rawUrl: string): ClassifiedWebcam | null {
  const trimmed = rawUrl.trim();
  if (!isSafeHttpsUrl(trimmed)) return null;
  const parsed = new URL(trimmed);
  const host = parsed.hostname.toLowerCase();

  const yt = youtubeEmbedOf(parsed);
  if (yt) {
    return {
      provider: "youtube",
      mode: "embed",
      pageUrl: yt.pageUrl,
      embedUrl: yt.embedUrl,
      attribution: "YouTube",
    };
  }

  if (matchesHost(host, "youtube.com") || matchesHost(host, "youtube-nocookie.com")) {
    return {
      provider: "youtube",
      mode: "link",
      pageUrl: trimmed,
      embedUrl: null,
      attribution: "YouTube",
    };
  }

  if (matchesHost(host, "gosurf.fr")) {
    return {
      provider: "gosurf",
      mode: "link",
      pageUrl: trimmed,
      embedUrl: null,
      attribution: "GoSurf",
    };
  }

  if (matchesHost(host, "viewsurf.com")) {
    return {
      provider: "viewsurf",
      mode: "link",
      pageUrl: trimmed,
      embedUrl: null,
      attribution: "Viewsurf",
    };
  }

  if (matchesHost(host, "surfline.com")) {
    return {
      provider: "surfline",
      mode: "link",
      pageUrl: trimmed,
      embedUrl: null,
      attribution: "Surfline",
    };
  }

  if (matchesHost(host, "skaping.com")) {
    return {
      provider: "skaping",
      mode: "embed",
      pageUrl: trimmed,
      embedUrl: trimmed,
      attribution: "Skaping",
    };
  }

  if (matchesHost(host, "vision-environnement.com")) {
    return {
      provider: "vision_environnement",
      mode: "link",
      pageUrl: trimmed,
      embedUrl: null,
      attribution: "Vision-Environnement",
    };
  }

  if (matchesHost(host, "windy.com")) {
    const isEmbed = host === "webcams.windy.com" || parsed.pathname.includes("/embed");
    return {
      provider: "windy",
      mode: isEmbed ? "embed" : "link",
      pageUrl: trimmed,
      embedUrl: isEmbed ? trimmed : null,
      attribution: "Windy.com",
    };
  }

  return {
    provider: "custom",
    mode: "link",
    pageUrl: trimmed,
    embedUrl: null,
    attribution: host.replace(/^www\./, ""),
  };
}

/** Great-circle distance between two coordinates in kilometres. */
export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
