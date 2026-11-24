# 082. Surf webcams aggregated on breaks and private spots

Status: accepted on 2026-11-24. Téo asked for an aggregation of surf webcams in both the web app and the mobile app, with embedded iframe players where permitted and at least external links for GoSurf, displayed at the top of the Reports tab on public breaks and on private spots (via their linked break or nearby coordinates).

## Context

Forecasts and buoys show offshore conditions, and community reports ([decision 067](067-reports-of-the-waves.md)) show what surfers photographed recently. Many coastal spots also have live or timelapse webcams, which let a surfer inspect the waves immediately.

Not all webcam providers permit framing or redistribution. GoSurf (`gosurf.fr`, operated by Viewsurf) and Viewsurf prohibit unauthorized framing, scraping, and hotlinking of their video streams in their terms of use, and offer no public embed API. Following Tonnr's strict data-source licensing rules ([decision 012](012-open-source.md), `docs/data-sources.md`), Tonnr never scrapes or frames providers that forbid it.

## Decision

### Hybrid aggregation: Windy Webcams API v3 + curated Tonnr catalogue

- **Windy Webcams API v3** (`packages/api/src/webcams.ts`): when the instance sets the optional `WINDY_WEBCAMS_API_KEY` header secret (following [decision 032](032-meteo-france-wind.md)), the API queries `GET https://api.windy.com/webcams/api/v3/webcams` by proximity (`nearby=lat,lon,radius`, default 10 km) through `@repo/upstream` (`fetchJsonOnce` with `x-windy-api-key` header). Answers are cached in memory for 8 minutes (under Windy's 10-minute free-tier token expiry), rate-limited, and degrade gracefully if Windy is unconfigured or unavailable. Whenever a Windy webcam is returned, clients show the mandatory attribution _"Webcams provided by Windy.com"_.
- **Curated catalogue** (`webcam` table in `packages/db/src/schema/webcams.ts`): operators maintain curated webcams in the admin app (`/webcams`) or in bulk via `pnpm --filter worker run job webcams <file> [--write]`. Each entry holds an optional `break_id`, coordinates, provider, `mode` (`"embed"` or `"link"`), `page_url`, optional `embed_url`, `attribution`, and `status` (`"active"` or `"hidden"`).
- **URL safety and link-only providers** (`packages/config/src/webcams.ts`): only clean `https://` URLs without credentials or control characters are accepted. YouTube watch/live/short/channel URLs are normalized to privacy-enhanced `youtube-nocookie.com/embed/...` embeds. Providers whose terms forbid framing (`gosurf`, `viewsurf`, `surfline`) are enforced as `mode: "link"` so GoSurf spots always open cleanly on `gosurf.fr` without framing their stream.
- **API procedures** (`packages/api/src/routers/webcams.ts`):
  - `v1.webcams.forPlace` (`callerProcedure`, `GET /v1/webcams`): accepts `breakId`, `spotId`, or `latitude`+`longitude`. For a private `spotId`, verifies the caller owns the spot or holds a shared list containing it (never leaking private coordinates), and includes curated webcams directly linked to the spot's `breakId` alongside nearby curated (within 5 km) and Windy webcams.
  - `v1.webcams.inArea` (`callerProcedure`, `GET /v1/webcams/area`): accepts `bbox` and returns direct curated `breakIds` and active curated + Windy webcam coordinates (snapped to 0.5° tiles and cached for 30 minutes on coastal zooms) so map markers on web and mobile can badge breaks and spots that have a webcam within `WEBCAM_MAP_RADIUS_KM` (650 m) without blocking `breaks.list`.
  - `v1.webcams.list`, `create`, `update`, `remove` (`adminProcedure` with `recordAction`): operator CRUD logged under `webcam.create`, `webcam.update`, and `webcam.delete`.

### Web and mobile UI

- **Public breaks**: `WebcamsSection` sits at the top of the **Reports** tab (`ReportsPanel` on web, `ReportsTab` on mobile), grouping live webcams above community photo/video reports.
- **Private spots**: `WebcamsSection` sits below the forecast summary fold in `SpotPanel` (web) and `PlaceForecast` (mobile), preserving `SHEET_FOLD` height on phones.
- **Players and links**: authorized embeds render in a 16:9 `<iframe>` on web (sandboxed with `allow-scripts allow-same-origin allow-presentation allow-popups`, `allowFullScreen`) and inline `react-native-webview` on mobile (with a dedicated `/webcam` fullscreen modal). When multiple embeddable cams exist, a compact switcher lets the surfer pick one without mounting several iframes at once. External-link webcams (GoSurf, Viewsurf, etc.) render as clean rows opening `pageUrl` in a new tab on web or `expo-web-browser` on mobile.
- If no webcams exist for a place, the section renders nothing.

## Rejected

- **Scraping or framing GoSurf / Viewsurf streams.** Violates their terms of use and breaks when `X-Frame-Options` / CSP blocks framing.
- **Committing a scraped webcam list into the repository.** Contradicts Tonnr's catalogue rule (no collected third-party lists in Git). Operators populate curated webcams through the admin UI or the worker CLI import command.
- **Persisting webcam answers offline for 7 days on phones (`KEPT_PROCEDURES`).** Windy free-tier tokens expire after 10 minutes, and live webcams require network connectivity anyway.

## Consequences

- Adding `react-native-webview` adds a native module to `apps/native`, requiring a new iOS and Android native build before it can be shipped to stores ([decision 075](075-building-and-updating-the-apps.md)).
- The migration `webcams` adds the `webcam` table. Deploy the API before the web/admin/native clients that call `v1.webcams.*`.
- Instances without `WINDY_WEBCAMS_API_KEY` continue working with zero errors and serve any curated webcams stored in Postgres.
