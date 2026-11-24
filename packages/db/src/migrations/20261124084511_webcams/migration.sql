CREATE TABLE "webcam" (
	"id" text PRIMARY KEY,
	"break_id" text,
	"name" text NOT NULL,
	"provider" text NOT NULL,
	"mode" text NOT NULL,
	"embed_url" text,
	"page_url" text NOT NULL,
	"latitude" double precision NOT NULL,
	"longitude" double precision NOT NULL,
	"attribution" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "webcam_breakId_idx" ON "webcam" ("break_id");--> statement-breakpoint
CREATE INDEX "webcam_position_idx" ON "webcam" ("latitude","longitude");--> statement-breakpoint
CREATE INDEX "webcam_status_idx" ON "webcam" ("status");--> statement-breakpoint
ALTER TABLE "webcam" ADD CONSTRAINT "webcam_break_id_surf_break_id_fkey" FOREIGN KEY ("break_id") REFERENCES "surf_break"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "webcam" ADD CONSTRAINT "webcam_created_by_user_id_fkey" FOREIGN KEY ("created_by") REFERENCES "user"("id") ON DELETE SET NULL;