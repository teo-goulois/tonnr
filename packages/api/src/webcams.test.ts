import {
  classifyWebcamUrl,
  haversineKm,
  isSafeHttpsUrl,
  normalizeWebcamUrl,
} from "@repo/config/webcams";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { testWebcams } from "./testing";
import { mergeWebcams, type PlaceWebcam, readWindyAreaPoints, readWindyWebcams } from "./webcams";

describe("webcam URL validation and classification", () => {
  it("accepts clean https urls and refuses unsafe urls", () => {
    expect(isSafeHttpsUrl("https://gosurf.fr/webcam/biarritz")).toBe(true);
    expect(isSafeHttpsUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe(true);
    expect(isSafeHttpsUrl("http://gosurf.fr/webcam")).toBe(false);
    expect(isSafeHttpsUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeHttpsUrl("data:text/html,<h1>hi</h1>")).toBe(false);
    expect(isSafeHttpsUrl("https://user:pass@example.com/cam")).toBe(false);
    expect(isSafeHttpsUrl("https://localhost/cam")).toBe(false);
    expect(isSafeHttpsUrl("https://example.com/\n")).toBe(false);
    expect(isSafeHttpsUrl("https://example.com/a\nb")).toBe(false);
  });

  it("normalizes YouTube urls to nocookie embeds and keeps GoSurf/Viewsurf link-only", () => {
    expect(classifyWebcamUrl("https://www.youtube.com/watch?v=abcdefghijk")).toEqual({
      provider: "youtube",
      mode: "embed",
      pageUrl: "https://www.youtube.com/watch?v=abcdefghijk",
      embedUrl: "https://www.youtube-nocookie.com/embed/abcdefghijk?rel=0&modestbranding=1",
      attribution: "YouTube",
    });

    expect(classifyWebcamUrl("https://youtu.be/abcdefghijk")).toMatchObject({
      provider: "youtube",
      mode: "embed",
      embedUrl: "https://www.youtube-nocookie.com/embed/abcdefghijk?rel=0&modestbranding=1",
    });

    expect(
      classifyWebcamUrl("https://www.youtube.com/channel/UC1234567890123456789012/live"),
    ).toMatchObject({
      provider: "youtube",
      mode: "embed",
      embedUrl:
        "https://www.youtube-nocookie.com/embed/live_stream?channel=UC1234567890123456789012&rel=0&modestbranding=1",
    });

    expect(classifyWebcamUrl("https://gosurf.fr/webcam/fr/biarritz")).toEqual({
      provider: "gosurf",
      mode: "link",
      pageUrl: "https://gosurf.fr/webcam/fr/biarritz",
      embedUrl: null,
      attribution: "GoSurf",
    });

    expect(classifyWebcamUrl("https://www.viewsurf.com/univers/surf/vue/12345")).toEqual({
      provider: "viewsurf",
      mode: "link",
      pageUrl: "https://www.viewsurf.com/univers/surf/vue/12345",
      embedUrl: null,
      attribution: "Viewsurf",
    });

    expect(classifyWebcamUrl("https://www.skaping.com/quiberon/grande-plage")).toMatchObject({
      provider: "skaping",
      mode: "embed",
      attribution: "Skaping",
    });
  });

  it("normalizes urls and computes distances accurately", () => {
    expect(normalizeWebcamUrl("https://www.GoSurf.fr/spot/")).toBe("gosurf.fr/spot");
    expect(haversineKm(43.4832, -1.5586, 43.4832, -1.5586)).toBe(0);
    const km = haversineKm(43.4832, -1.5586, 43.6645, -1.4426);
    expect(km).toBeGreaterThan(20);
    expect(km).toBeLessThan(26);
  });
});

describe("readWindyWebcams", () => {
  it("parses active Windy v3 webcams with live and day players sorted by distance", () => {
    const cams = readWindyWebcams(
      {
        webcams: [
          {
            webcamId: 1002,
            title: "Anglet — Plage des Cavaliers",
            status: "active",
            location: { latitude: 43.527, longitude: -1.529 },
            player: {
              day: "https://webcams.windy.com/webcams/public/embed/player/1002/day",
            },
            urls: { detail: "https://www.windy.com/webcams/1002" },
            images: {
              current: { preview: "https://images-webcams.windy.com/02/1002/current/preview.jpg" },
            },
          },
          {
            webcamId: 1001,
            title: "Biarritz — Grande Plage",
            status: "active",
            location: { latitude: 43.485, longitude: -1.558 },
            player: {
              live: {
                available: true,
                embed: "https://webcams.windy.com/webcams/public/embed/player/1001/live",
              },
              day: {
                available: true,
                embed: "https://webcams.windy.com/webcams/public/embed/player/1001/day",
              },
            },
            urls: {
              detail: "https://www.windy.com/webcams/1001",
              provider: "https://gosurf.fr/webcam/fr/7/Biarritz-La-Cote-des-Basques",
            },
          },
          {
            webcamId: 1003,
            title: "Offline camera",
            status: "inactive",
            location: { latitude: 43.484, longitude: -1.557 },
            player: {
              live: "https://webcams.windy.com/webcams/public/embed/player/1003/live",
            },
          },
        ],
      },
      { latitude: 43.4832, longitude: -1.5586 },
    );

    expect(cams).toHaveLength(2);
    expect(cams?.[0]).toMatchObject({
      id: "windy:1001",
      name: "Biarritz — Grande Plage",
      provider: "windy",
      mode: "embed",
      embedUrl: "https://webcams.windy.com/webcams/public/embed/player/1001/live",
      pageUrl: "https://www.windy.com/webcams/1001",
      sourceUrl: "https://gosurf.fr/webcam/fr/7/Biarritz-La-Cote-des-Basques",
      sourceName: "GoSurf",
      live: true,
      attribution: "Windy.com",
    });
    expect(cams?.[1]).toMatchObject({
      id: "windy:1002",
      mode: "embed",
      embedUrl: "https://webcams.windy.com/webcams/public/embed/player/1002/day",
      live: false,
    });
  });

  it("drops unsafe player urls and falls back to link mode", () => {
    const cams = readWindyWebcams(
      {
        webcams: [
          {
            webcamId: 42,
            title: "Spot Cam",
            status: "active",
            player: { live: "javascript:alert(1)" },
            urls: { detail: "https://www.windy.com/webcams/42" },
          },
        ],
      },
      { latitude: 43.5, longitude: -1.5 },
    );
    expect(cams).toEqual([
      expect.objectContaining({
        id: "windy:42",
        mode: "link",
        embedUrl: null,
        pageUrl: "https://www.windy.com/webcams/42",
        live: false,
      }),
    ]);
  });
});

describe("mergeWebcams", () => {
  const base = (overrides: Partial<PlaceWebcam>): PlaceWebcam => ({
    id: "cam-1",
    name: "Cam",
    provider: "custom",
    mode: "embed",
    embedUrl: "https://www.youtube-nocookie.com/embed/abcdefghijk",
    pageUrl: "https://www.youtube.com/watch?v=abcdefghijk",
    sourceUrl: null,
    sourceName: null,
    thumbnailUrl: null,
    live: true,
    attribution: "YouTube",
    distanceKm: 0.2,
    direct: false,
    ...overrides,
  });

  it("puts direct curated embeds first, keeps GoSurf links, and deduplicates by url", () => {
    const merged = mergeWebcams(
      [
        base({
          id: "gosurf-1",
          name: "Biarritz — GoSurf",
          provider: "gosurf",
          mode: "link",
          embedUrl: null,
          pageUrl: "https://gosurf.fr/webcam/fr/biarritz",
          attribution: "GoSurf",
          direct: true,
          distanceKm: 0,
        }),
        base({
          id: "yt-1",
          name: "Biarritz — Live",
          provider: "youtube",
          mode: "embed",
          direct: true,
          distanceKm: 0,
        }),
      ],
      [
        base({
          id: "windy:1",
          name: "Windy Duplicate",
          provider: "windy",
          pageUrl: "https://youtube.com/watch?v=abcdefghijk",
          embedUrl: "https://webcams.windy.com/webcams/public/embed/player/1/live",
          attribution: "Windy.com",
        }),
        base({
          id: "windy:2",
          name: "Anglet — Windy",
          provider: "windy",
          pageUrl: "https://www.windy.com/webcams/2",
          embedUrl: "https://webcams.windy.com/webcams/public/embed/player/2/live",
          attribution: "Windy.com",
          distanceKm: 2.3,
        }),
      ],
    );

    expect(merged.map((cam) => cam.id)).toEqual(["yt-1", "gosurf-1", "windy:2"]);
  });
});

describe("createWebcams", () => {
  it("returns empty without calling upstream when WINDY_WEBCAMS_API_KEY is unset", async () => {
    const stub = testWebcams({ webcams: [] }, { apiKey: null });
    expect(stub.webcams.configured).toBe(false);
    const result = await Effect.runPromise(stub.webcams.nearby(43.48, -1.56));
    expect(result).toEqual({ webcams: [], windyUnavailable: false });
    expect(stub.asked).toHaveLength(0);
  });

  it("sends the key in the x-windy-api-key header and caches results for 8 minutes", async () => {
    const stub = testWebcams(
      {
        webcams: [
          {
            webcamId: 7,
            title: "Côte des Basques",
            status: "active",
            location: { latitude: 43.479, longitude: -1.567 },
            player: { live: "https://webcams.windy.com/webcams/public/embed/player/7/live" },
          },
        ],
      },
      { apiKey: "secret-key", startsAt: 1000 },
    );

    const first = await Effect.runPromise(stub.webcams.nearby(43.481, -1.561));
    const second = await Effect.runPromise(stub.webcams.nearby(43.482, -1.562));
    expect(first.webcams).toHaveLength(1);
    expect(second.webcams).toHaveLength(1);
    expect(stub.asked).toHaveLength(1);
    expect(stub.asked[0]?.headers).toEqual({ "x-windy-api-key": "secret-key" });
    expect(stub.asked[0]?.url).not.toContain("secret-key");

    // After 9 minutes the cache expires and refetches.
    stub.at(1000 + 9 * 60 * 1000);
    await Effect.runPromise(stub.webcams.nearby(43.481, -1.561));
    expect(stub.asked).toHaveLength(2);
  });

  it("degrades gracefully and backs off on upstream failures", async () => {
    const stub = testWebcams(503, { startsAt: 1000 });
    const first = await Effect.runPromise(stub.webcams.nearby(43.48, -1.56));
    expect(first).toEqual({ webcams: [], windyUnavailable: true });
    expect(stub.asked).toHaveLength(1);

    // During backoff (10s later), does not call upstream again.
    stub.at(11_000);
    const second = await Effect.runPromise(stub.webcams.nearby(43.48, -1.56));
    expect(second).toEqual({ webcams: [], windyUnavailable: true });
    expect(stub.asked).toHaveLength(1);
  });

  it("extracts active webcam coordinates in a map bbox and caches snapped tiles", async () => {
    expect(
      readWindyAreaPoints({
        total: 2,
        webcams: [
          { status: "active", location: { latitude: 43.485, longitude: -1.558 } },
          { status: "inactive", location: { latitude: 43.49, longitude: -1.56 } },
        ],
      }),
    ).toEqual({
      total: 2,
      points: [{ latitude: 43.485, longitude: -1.558 }],
    });

    const stub = testWebcams(
      {
        total: 1,
        webcams: [{ status: "active", location: { latitude: 43.485, longitude: -1.558 } }],
      },
      { apiKey: "secret-key", startsAt: 1000 },
    );

    // Continent-wide bbox skips Windy entirely.
    expect(await Effect.runPromise(stub.webcams.inArea([-10, 35, 15, 55]))).toEqual([]);
    expect(stub.asked).toHaveLength(0);

    // Coastal bbox snaps to 0.5° grid and caches for 30 minutes across minor pans.
    const first = await Effect.runPromise(stub.webcams.inArea([-1.8, 43.3, -1.2, 43.7]));
    const second = await Effect.runPromise(stub.webcams.inArea([-1.75, 43.35, -1.25, 43.65]));
    expect(first).toEqual([{ latitude: 43.485, longitude: -1.558 }]);
    expect(second).toEqual(first);
    expect(stub.asked).toHaveLength(1);
    expect(stub.asked[0]?.url).toContain("bbox=44%2C-1%2C43%2C-2");
    expect(stub.asked[0]?.url).toContain("include=location");
  });
});
