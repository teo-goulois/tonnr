import { WEBCAM_MODES, WEBCAM_PROVIDERS, WEBCAM_STATUSES } from "@repo/config/webcams";
import { doublePrecision, index, pgTable, text, timestamp } from "drizzle-orm/pg-core";

import { user } from "./auth";
import { surfBreak } from "./spots";

// Curated surf webcams tied to a break of the catalogue and/or placed by coordinates: authorized
// iframe embeds (YouTube Live, Skaping, municipalities) and external links to sources whose terms
// forbid framing (such as GoSurf or Viewsurf). Combined at read time with Windy Webcams API v3
// when the instance holds a key. Decision 082.

export const webcam = pgTable(
  "webcam",
  {
    id: text("id").primaryKey(),
    // Optional direct link to a break of the catalogue. Stays if the break is deleted.
    breakId: text("break_id").references(() => surfBreak.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    provider: text("provider", { enum: WEBCAM_PROVIDERS }).notNull(),
    // `embed` shows an authorized player inline; `link` opens the official webpage externally.
    mode: text("mode", { enum: WEBCAM_MODES }).notNull(),
    // HTTPS player address loaded in an iframe/WebView when `mode` is `embed`. Null for `link`.
    embedUrl: text("embed_url"),
    // Official HTTPS webpage of the webcam, always shown as attribution or primary link target.
    pageUrl: text("page_url").notNull(),
    latitude: doublePrecision("latitude").notNull(),
    longitude: doublePrecision("longitude").notNull(),
    attribution: text("attribution").notNull(),
    status: text("status", { enum: WEBCAM_STATUSES }).default("active").notNull(),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [
    index("webcam_breakId_idx").on(table.breakId),
    index("webcam_position_idx").on(table.latitude, table.longitude),
    index("webcam_status_idx").on(table.status),
  ],
);
