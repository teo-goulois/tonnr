import { ORPCError } from "@orpc/server";
import {
  classifyWebcamUrl,
  haversineKm,
  isSafeHttpsUrl,
  LINK_ONLY_PROVIDERS,
  WEBCAM_CURATED_RADIUS_KM,
  WEBCAM_MAX_RESULTS,
  WEBCAM_MODES,
  WEBCAM_PROVIDERS,
  WEBCAM_RADIUS_KM,
  WEBCAM_STATUSES,
  type WebcamMode,
  type WebcamProvider,
} from "@repo/config/webcams";
import type { Database } from "@repo/db";
import { stationListMember, stationListSpot } from "@repo/db/schema/lists";
import { spot, surfBreak } from "@repo/db/schema/spots";
import { webcam } from "@repo/db/schema/webcams";
import {
  and,
  asc,
  desc,
  eq,
  exists,
  gte,
  inArray,
  isNull,
  lte,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { Effect } from "effect";
import { z } from "zod";

import { recordAction } from "../actions";
import { type Bbox, bboxSchema, inBbox } from "../bbox";
import { adminProcedure, type Caller, callerProcedure } from "../index";
import { hasControlCharacter } from "../text";
import { mergeWebcams, type PlaceWebcam, type WebcamPoint } from "../webcams";

const NUMBER = /^-?\d+(\.\d+)?$/;
const numeric = <Checked extends z.ZodType<number>>(checked: Checked) =>
  z.preprocess(
    (given) => (typeof given === "string" && NUMBER.test(given.trim()) ? Number(given) : given),
    checked,
  );

const safeName = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .refine((value) => !hasControlCharacter(value), "must not contain control characters");

const safeHttpsUrl = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .refine((value) => isSafeHttpsUrl(value), "must be a valid https URL");

export const placeWebcamSchema = z.object({
  id: z.string(),
  name: z.string(),
  provider: z.enum(WEBCAM_PROVIDERS),
  mode: z.enum(WEBCAM_MODES),
  embedUrl: z.string().nullable(),
  pageUrl: z.string(),
  sourceUrl: z.string().nullable(),
  sourceName: z.string().nullable(),
  thumbnailUrl: z.string().nullable(),
  live: z.boolean(),
  attribution: z.string(),
  distanceKm: z.number().nullable(),
  direct: z.boolean(),
});

const curatedWebcamSchema = z.object({
  id: z.string(),
  breakId: z.string().nullable(),
  breakName: z.string().nullable(),
  name: z.string(),
  provider: z.enum(WEBCAM_PROVIDERS),
  mode: z.enum(WEBCAM_MODES),
  embedUrl: z.string().nullable(),
  pageUrl: z.string(),
  latitude: z.number(),
  longitude: z.number(),
  attribution: z.string(),
  status: z.enum(WEBCAM_STATUSES),
  createdAt: z.date(),
  updatedAt: z.date(),
});

const forPlaceInput = z
  .object({
    breakId: z.string().min(1).max(128).optional(),
    spotId: z.string().min(1).max(128).optional(),
    latitude: numeric(z.number().min(-90).max(90)).optional(),
    longitude: numeric(z.number().min(-180).max(180)).optional(),
    radiusKm: numeric(z.number().min(1).max(30)).optional(),
  })
  .refine(
    (value) =>
      value.breakId !== undefined ||
      value.spotId !== undefined ||
      (value.latitude !== undefined && value.longitude !== undefined),
    "provide breakId, spotId, or latitude and longitude",
  );

const webcamCreateInput = z.object({
  breakId: z.string().min(1).max(128).nullable().optional(),
  name: safeName,
  provider: z.enum(WEBCAM_PROVIDERS).optional(),
  mode: z.enum(WEBCAM_MODES).optional(),
  pageUrl: safeHttpsUrl,
  embedUrl: safeHttpsUrl.nullable().optional(),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  attribution: safeName.optional(),
  status: z.enum(WEBCAM_STATUSES).default("active"),
});

const webcamUpdateInput = z.object({
  id: z.string().min(1).max(128),
  breakId: z.string().min(1).max(128).nullable().optional(),
  name: safeName.optional(),
  provider: z.enum(WEBCAM_PROVIDERS).optional(),
  mode: z.enum(WEBCAM_MODES).optional(),
  pageUrl: safeHttpsUrl.optional(),
  embedUrl: safeHttpsUrl.nullable().optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  attribution: safeName.optional(),
  status: z.enum(WEBCAM_STATUSES).optional(),
});

/** Reads a private spot only if the caller owns it or holds a shared list containing it. */
async function readableSpot(db: Database, caller: Caller, spotId: string) {
  const inLists = (lists: SQL) =>
    exists(
      db
        .select({ one: sql`1` })
        .from(stationListSpot)
        .where(and(eq(stationListSpot.spotId, spot.id), lists)),
    );
  const readable =
    caller.via === "session"
      ? or(
          eq(spot.userId, caller.userId),
          inLists(
            inArray(
              stationListSpot.listId,
              db
                .select({ listId: stationListMember.listId })
                .from(stationListMember)
                .where(eq(stationListMember.userId, caller.userId)),
            ),
          ),
        )
      : caller.via === "link"
        ? inLists(eq(stationListSpot.listId, caller.listId))
        : null;
  if (!readable) return null;
  const [found] = await db
    .select()
    .from(spot)
    .where(and(eq(spot.id, spotId), readable));
  return found ?? null;
}

const roundKm = (km: number) => Math.round(km * 10) / 10;

/**
 * Curated active webcams for a place. When querying a catalogue break (`forBreak = true`),
 * curated webcams explicitly assigned to another break are excluded so one beach's webcam does
 * not bleed onto neighboring breaks.
 */
async function curatedWebcamsFor(
  db: Database,
  point: { latitude: number; longitude: number },
  breakId: string | null,
  radiusKm = WEBCAM_CURATED_RADIUS_KM,
  forBreak = false,
): Promise<PlaceWebcam[]> {
  // Bounding box pre-filter so Postgres uses `webcam_position_idx` cleanly.
  const latDelta = radiusKm / 111;
  const cosLat = Math.max(0.1, Math.cos((point.latitude * Math.PI) / 180));
  const lonDelta = radiusKm / (111 * cosLat);

  const nearbyCondition = and(
    gte(webcam.latitude, point.latitude - latDelta),
    lte(webcam.latitude, point.latitude + latDelta),
    gte(webcam.longitude, point.longitude - lonDelta),
    lte(webcam.longitude, point.longitude + lonDelta),
  );
  const matchCondition = breakId
    ? forBreak
      ? or(eq(webcam.breakId, breakId), and(isNull(webcam.breakId), nearbyCondition))
      : or(eq(webcam.breakId, breakId), nearbyCondition)
    : nearbyCondition;

  const rows = await db
    .select()
    .from(webcam)
    .where(and(eq(webcam.status, "active"), matchCondition));

  const results: PlaceWebcam[] = [];
  for (const row of rows) {
    const direct = breakId !== null && row.breakId === breakId;
    const distance = haversineKm(point.latitude, point.longitude, row.latitude, row.longitude);
    if (!direct && distance > radiusKm) continue;
    const safeEmbed =
      row.mode === "embed" && row.embedUrl && isSafeHttpsUrl(row.embedUrl) ? row.embedUrl : null;
    results.push({
      id: row.id,
      name: row.name,
      provider: row.provider,
      mode: safeEmbed ? "embed" : "link",
      embedUrl: safeEmbed,
      pageUrl: row.pageUrl,
      sourceUrl: null,
      sourceName: null,
      thumbnailUrl: null,
      live: safeEmbed !== null,
      attribution: row.attribution,
      distanceKm: roundKm(distance),
      direct,
    });
  }
  return results;
}

function resolveWebcamInput(fields: {
  pageUrl: string;
  embedUrl?: string | null | undefined;
  provider?: WebcamProvider | undefined;
  mode?: WebcamMode | undefined;
  attribution?: string | undefined;
}) {
  const classified = classifyWebcamUrl(fields.pageUrl);
  if (!classified) {
    throw new ORPCError("BAD_REQUEST", { message: "The webcam URL must be a valid https URL." });
  }
  const provider = fields.provider ?? classified.provider;
  const requestedMode = fields.mode ?? classified.mode;
  if (requestedMode === "embed" && LINK_ONLY_PROVIDERS.has(provider)) {
    throw new ORPCError("BAD_REQUEST", {
      message: `${provider} webcams must be saved as external links ("link"), not iframes.`,
    });
  }
  const embedUrl =
    requestedMode === "embed" ? (fields.embedUrl ?? classified.embedUrl ?? fields.pageUrl) : null;
  if (requestedMode === "embed" && (!embedUrl || !isSafeHttpsUrl(embedUrl))) {
    throw new ORPCError("BAD_REQUEST", {
      message: "An embedded webcam requires a valid https embed URL.",
    });
  }
  return {
    provider,
    mode: requestedMode,
    pageUrl: classified.pageUrl,
    embedUrl,
    attribution: fields.attribution ?? classified.attribution,
  };
}

export const webcamsRouter = {
  forPlace: callerProcedure
    .route({
      method: "GET",
      path: "/webcams",
      summary: "Webcams for a surf break, a spot, or a point on the coast",
      description:
        "Returns curated webcams attached to the break or near the place alongside nearby " +
        "Windy Webcams API v3 streams when configured. Each entry declares whether it may be " +
        "embedded inline (`embed`) or opened on the provider's site (`link`). Decision 082.",
      tags: ["Webcams"],
    })
    .input(forPlaceInput)
    .output(
      z.object({
        webcams: z.array(placeWebcamSchema),
        attribution: z.object({
          windy: z.boolean(),
        }),
      }),
    )
    .handler(async ({ input, context }) => {
      let point: { latitude: number; longitude: number };
      let linkedBreakId: string | null = null;

      if (input.breakId) {
        const [found] = await context.db
          .select({
            id: surfBreak.id,
            latitude: surfBreak.latitude,
            longitude: surfBreak.longitude,
          })
          .from(surfBreak)
          .where(eq(surfBreak.id, input.breakId));
        if (!found) {
          throw new ORPCError("NOT_FOUND", { message: `No break "${input.breakId}".` });
        }
        point = { latitude: found.latitude, longitude: found.longitude };
        linkedBreakId = found.id;
      } else if (input.spotId) {
        const found = await readableSpot(context.db, context.caller, input.spotId);
        if (!found) {
          throw new ORPCError("NOT_FOUND", { message: `No spot "${input.spotId}".` });
        }
        point = { latitude: found.latitude, longitude: found.longitude };
        linkedBreakId = found.breakId;
      } else {
        point = {
          latitude: input.latitude as number,
          longitude: input.longitude as number,
        };
      }

      const radiusKm = input.radiusKm ?? WEBCAM_RADIUS_KM;
      const [curated, windy] = await Promise.all([
        curatedWebcamsFor(
          context.db,
          point,
          linkedBreakId,
          Math.min(radiusKm, WEBCAM_CURATED_RADIUS_KM),
          input.breakId !== undefined,
        ),
        context.webcams
          ? Effect.runPromise(context.webcams.nearby(point.latitude, point.longitude, radiusKm))
          : Promise.resolve({ webcams: [] as PlaceWebcam[], windyUnavailable: false }),
      ]);

      const merged = mergeWebcams(curated, windy.webcams, WEBCAM_MAX_RESULTS);
      return {
        webcams: merged,
        attribution: {
          windy: merged.some((cam) => cam.provider === "windy"),
        },
      };
    }),

  inArea: callerProcedure
    .route({
      method: "GET",
      path: "/webcams/area",
      summary: "Active webcam positions in a map area",
      description:
        "Returns coordinates of active curated and Windy webcams inside a bounding box plus " +
        "direct curated break IDs, so map markers can highlight spots that have a webcam. " +
        "Decision 082.",
      tags: ["Webcams"],
    })
    .input(z.object({ bbox: bboxSchema }))
    .output(
      z.object({
        breakIds: z.array(z.string()),
        points: z.array(z.object({ latitude: z.number(), longitude: z.number() })),
      }),
    )
    .handler(async ({ input, context }) => {
      const [west, south, east, north] = input.bbox;
      // Slightly buffer the viewport so spots near the edge still match webcams just outside it.
      const pad = 0.03;
      const buffered: Bbox = [
        Math.max(-180, west - pad),
        Math.max(-90, south - pad),
        Math.min(180, east + pad),
        Math.min(90, north + pad),
      ];

      const [curatedRows, windyPoints] = await Promise.all([
        context.db
          .select({
            breakId: webcam.breakId,
            latitude: webcam.latitude,
            longitude: webcam.longitude,
          })
          .from(webcam)
          .where(
            and(eq(webcam.status, "active"), inBbox(webcam.latitude, webcam.longitude, buffered)),
          )
          .limit(500),
        context.webcams
          ? Effect.runPromise(context.webcams.inArea(buffered))
          : Promise.resolve([] as WebcamPoint[]),
      ]);

      const breakIds = new Set<string>();
      const points: WebcamPoint[] = [];
      for (const row of curatedRows) {
        if (row.breakId) {
          breakIds.add(row.breakId);
        } else {
          points.push({ latitude: row.latitude, longitude: row.longitude });
        }
      }
      for (const point of windyPoints) {
        points.push(point);
      }

      return {
        breakIds: [...breakIds],
        points,
      };
    }),

  list: adminProcedure
    .route({
      method: "GET",
      path: "/admin/webcams",
      summary: "List curated webcams in the admin",
      description: "Operator only. Lists curated webcams managed in the instance's catalogue.",
      tags: ["Webcams"],
    })
    .input(
      z
        .object({
          breakId: z.string().min(1).max(128).optional(),
        })
        .optional(),
    )
    .output(
      z.object({
        webcams: z.array(curatedWebcamSchema),
        windyConfigured: z.boolean(),
      }),
    )
    .handler(async ({ input, context }) => {
      const rows = await context.db
        .select({
          webcam,
          breakName: surfBreak.name,
        })
        .from(webcam)
        .leftJoin(surfBreak, eq(surfBreak.id, webcam.breakId))
        .where(input?.breakId ? eq(webcam.breakId, input.breakId) : undefined)
        .orderBy(desc(webcam.updatedAt), asc(webcam.name));

      return {
        webcams: rows.map(({ webcam: row, breakName }) => ({
          id: row.id,
          breakId: row.breakId,
          breakName,
          name: row.name,
          provider: row.provider,
          mode: row.mode,
          embedUrl: row.embedUrl,
          pageUrl: row.pageUrl,
          latitude: row.latitude,
          longitude: row.longitude,
          attribution: row.attribution,
          status: row.status,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
        })),
        windyConfigured: context.webcams?.configured ?? false,
      };
    }),

  create: adminProcedure
    .route({
      method: "POST",
      path: "/admin/webcams",
      successStatus: 201,
      summary: "Add a curated webcam to the catalogue",
      description: "Operator only. Records the addition in the operator action log.",
      tags: ["Webcams"],
    })
    .input(webcamCreateInput)
    .output(curatedWebcamSchema)
    .handler(async ({ input, context }) => {
      const resolved = resolveWebcamInput(input);
      const breakId = input.breakId ?? null;

      const created = await context.db.transaction(async (tx) => {
        let breakName: string | null = null;
        if (breakId) {
          const [found] = await tx
            .select({ id: surfBreak.id, name: surfBreak.name })
            .from(surfBreak)
            .where(eq(surfBreak.id, breakId));
          if (!found) {
            throw new ORPCError("NOT_FOUND", { message: `No break "${breakId}".` });
          }
          breakName = found.name;
        }
        const [row] = await tx
          .insert(webcam)
          .values({
            id: crypto.randomUUID(),
            breakId,
            name: input.name,
            provider: resolved.provider,
            mode: resolved.mode,
            embedUrl: resolved.embedUrl,
            pageUrl: resolved.pageUrl,
            latitude: input.latitude,
            longitude: input.longitude,
            attribution: resolved.attribution,
            status: input.status,
            createdBy: context.session.user.id,
          })
          .returning();
        if (!row) throw new ORPCError("INTERNAL_SERVER_ERROR");

        await recordAction(tx, {
          operatorId: context.session.user.id,
          action: "webcam.create",
          developer: null,
          changes: {
            webcamId: row.id,
            ...(breakId ? { breakId } : {}),
          },
        });
        return { row, breakName };
      });

      return {
        ...created.row,
        breakName: created.breakName,
      };
    }),

  update: adminProcedure
    .route({
      method: "PATCH",
      path: "/admin/webcams/{id}",
      summary: "Update a curated webcam",
      description: "Operator only. Records the change in the operator action log.",
      tags: ["Webcams"],
    })
    .input(webcamUpdateInput)
    .output(curatedWebcamSchema)
    .handler(async ({ input, context }) => {
      const updated = await context.db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(webcam)
          .where(eq(webcam.id, input.id))
          .for("update");
        if (!existing) {
          throw new ORPCError("NOT_FOUND", { message: `No webcam "${input.id}".` });
        }

        const nextBreakId = input.breakId === undefined ? existing.breakId : input.breakId;
        let breakName: string | null = null;
        if (nextBreakId) {
          const [found] = await tx
            .select({ id: surfBreak.id, name: surfBreak.name })
            .from(surfBreak)
            .where(eq(surfBreak.id, nextBreakId));
          if (!found) {
            throw new ORPCError("NOT_FOUND", { message: `No break "${nextBreakId}".` });
          }
          breakName = found.name;
        }

        const resolved = resolveWebcamInput({
          pageUrl: input.pageUrl ?? existing.pageUrl,
          embedUrl: input.embedUrl === undefined ? existing.embedUrl : input.embedUrl,
          provider: input.provider ?? existing.provider,
          mode: input.mode ?? existing.mode,
          attribution: input.attribution ?? existing.attribution,
        });

        const [row] = await tx
          .update(webcam)
          .set({
            breakId: nextBreakId,
            name: input.name ?? existing.name,
            provider: resolved.provider,
            mode: resolved.mode,
            embedUrl: resolved.embedUrl,
            pageUrl: resolved.pageUrl,
            latitude: input.latitude ?? existing.latitude,
            longitude: input.longitude ?? existing.longitude,
            attribution: resolved.attribution,
            status: input.status ?? existing.status,
          })
          .where(eq(webcam.id, input.id))
          .returning();
        if (!row) throw new ORPCError("INTERNAL_SERVER_ERROR");

        await recordAction(tx, {
          operatorId: context.session.user.id,
          action: "webcam.update",
          developer: null,
          changes: {
            webcamId: row.id,
            ...(nextBreakId ? { breakId: nextBreakId } : {}),
          },
        });
        return { row, breakName };
      });

      return {
        ...updated.row,
        breakName: updated.breakName,
      };
    }),

  remove: adminProcedure
    .route({
      method: "DELETE",
      path: "/admin/webcams/{id}",
      summary: "Delete a curated webcam",
      description: "Operator only. Records the deletion in the operator action log.",
      tags: ["Webcams"],
    })
    .input(z.object({ id: z.string().min(1).max(128) }))
    .output(z.object({ deleted: z.literal(true) }))
    .handler(async ({ input, context }) => {
      await context.db.transaction(async (tx) => {
        const [deleted] = await tx
          .delete(webcam)
          .where(eq(webcam.id, input.id))
          .returning({ id: webcam.id, breakId: webcam.breakId });
        if (!deleted) {
          throw new ORPCError("NOT_FOUND", { message: `No webcam "${input.id}".` });
        }
        await recordAction(tx, {
          operatorId: context.session.user.id,
          action: "webcam.delete",
          developer: null,
          changes: {
            webcamId: deleted.id,
            ...(deleted.breakId ? { breakId: deleted.breakId } : {}),
          },
        });
      });
      return { deleted: true as const };
    }),
};
