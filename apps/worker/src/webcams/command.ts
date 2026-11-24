import { readFile } from "node:fs/promises";
import path from "node:path";

import {
  classifyWebcamUrl,
  isSafeHttpsUrl,
  LINK_ONLY_PROVIDERS,
  normalizeWebcamUrl,
  WEBCAM_MODES,
  WEBCAM_PROVIDERS,
  WEBCAM_STATUSES,
} from "@repo/config/webcams";
import type { Database } from "@repo/db";
import { surfBreak } from "@repo/db/schema/spots";
import { webcam } from "@repo/db/schema/webcams";
import { inArray } from "drizzle-orm";
import { z } from "zod";

import { type Outcome, readArguments, refused } from "../command";

// `job webcams <file> [--write]`: imports curated webcams (YouTube Live, Skaping, municipalities,
// GoSurf/Viewsurf links, etc.) from a local JSON file. Dry-run by default; writes only with
// `--write`. Decision 082.

const entrySchema = z.object({
  name: z.string().trim().min(1).max(120),
  pageUrl: z
    .string()
    .trim()
    .min(1)
    .max(2048)
    .refine((value) => isSafeHttpsUrl(value), "must be a valid https URL"),
  embedUrl: z
    .string()
    .trim()
    .min(1)
    .max(2048)
    .refine((value) => isSafeHttpsUrl(value), "must be a valid https URL")
    .nullable()
    .optional(),
  provider: z.enum(WEBCAM_PROVIDERS).optional(),
  mode: z.enum(WEBCAM_MODES).optional(),
  attribution: z.string().trim().min(1).max(120).optional(),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  breakId: z.string().trim().min(1).max(128).nullable().optional(),
  status: z.enum(WEBCAM_STATUSES).default("active"),
});

const fileSchema = z.union([
  z.array(entrySchema),
  z.object({ webcams: z.array(entrySchema) }).transform((value) => value.webcams),
]);

export async function addWebcamsFile(db: Database, args: string[]): Promise<Outcome> {
  const read = readArguments(args);
  if (!read) return refused("Usage: job webcams <file> [--write]");

  const file = path.resolve(process.env.INIT_CWD ?? process.cwd(), read.value);
  let rawText: string;
  try {
    rawText = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(
      await readFile(file),
    );
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return refused(`${file} could not be read: ${reason}`);
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return refused(`Invalid JSON in ${file}: ${reason}`);
  }

  const checked = fileSchema.safeParse(parsedJson);
  if (!checked.success) {
    return refused("The file was refused, and nothing was stored:", checked.error.message);
  }

  const existingRows = await db.select({ pageUrl: webcam.pageUrl }).from(webcam);
  const known = new Set(existingRows.map((row) => normalizeWebcamUrl(row.pageUrl)));

  const breakIds = [
    ...new Set(
      checked.data.map((item) => item.breakId).filter((id): id is string => typeof id === "string"),
    ),
  ];
  const validBreaks = new Set(
    breakIds.length > 0
      ? (
          await db
            .select({ id: surfBreak.id })
            .from(surfBreak)
            .where(inArray(surfBreak.id, breakIds))
        ).map((row) => row.id)
      : [],
  );

  const toInsert: (typeof webcam.$inferInsert)[] = [];
  let skippedExisting = 0;

  for (const item of checked.data) {
    const classified = classifyWebcamUrl(item.pageUrl);
    if (!classified) {
      return refused(`Invalid webcam URL for "${item.name}": ${item.pageUrl}`);
    }
    const provider = item.provider ?? classified.provider;
    const mode = item.mode ?? classified.mode;
    if (mode === "embed" && LINK_ONLY_PROVIDERS.has(provider)) {
      return refused(`"${item.name}": ${provider} webcams must use mode "link", not "embed".`);
    }
    if (item.breakId && !validBreaks.has(item.breakId)) {
      return refused(`"${item.name}": break "${item.breakId}" does not exist in the catalogue.`);
    }
    const normalized = normalizeWebcamUrl(classified.pageUrl);
    if (known.has(normalized)) {
      skippedExisting += 1;
      continue;
    }
    known.add(normalized);

    const embedUrl =
      mode === "embed" ? (item.embedUrl ?? classified.embedUrl ?? item.pageUrl) : null;
    if (mode === "embed" && (!embedUrl || !isSafeHttpsUrl(embedUrl))) {
      return refused(`"${item.name}": embed mode requires a valid https embedUrl.`);
    }

    toInsert.push({
      id: crypto.randomUUID(),
      breakId: item.breakId ?? null,
      name: item.name,
      provider,
      mode,
      embedUrl,
      pageUrl: classified.pageUrl,
      latitude: item.latitude,
      longitude: item.longitude,
      attribution: item.attribution ?? classified.attribution,
      status: item.status,
      createdBy: null,
    });
  }

  if (read.write && toInsert.length > 0) {
    await db.insert(webcam).values(toInsert);
  }

  const lines = [
    `webcams: ${checked.data.length} listed. ${toInsert.length} ${read.write ? "added" : "to add"}, ${skippedExisting} already in the catalogue.`,
  ];
  if (!read.write) {
    lines.push(
      `Nothing was stored. Run it again with --write to store it: job webcams ${read.value} --write`,
    );
  }
  return { ok: true, lines };
}
