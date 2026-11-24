import {
  partitionWebcams,
  type PlaceWebcam,
  type PlaceWebcamsAnswer,
  providerLabel,
} from "@repo/client/webcams/types";
import { Badge } from "@repo/ui/components/ui/badge";
import { Skeleton } from "@repo/ui/components/ui/skeleton";
import { ExternalLinkIcon, VideoCameraIcon } from "@repo/ui/icon";
import { cn } from "@repo/ui/lib/utils";
import { useEffect, useState } from "react";

import { formatDistance } from "@/lib/units";
import { m } from "@/paraglide/messages.js";

import type { Loadable } from "../viewer/types";

// Live and timelapse surf webcams for a break or a private spot: inline iframe players for
// authorized embeds (Windy, YouTube Live, Skaping, etc.) and external links for sources whose
// terms forbid framing (GoSurf, Viewsurf, Surfline). Decision 082.

const chipClass = cn(
  "inline-flex h-8 shrink-0 cursor-pointer items-center rounded-full px-s",
  "text-s font-medium whitespace-nowrap text-neutral-7",
  "bg-neutral-3-transparent outline-none focus-ring",
  "transition-colors duration-(--motion-duration) ease-theme",
  "hover:text-neutral-10 aria-selected:bg-neutral-10 aria-selected:text-neutral-1",
);

function WindyCreditLink({ className }: { className?: string }) {
  return (
    <a
      href="https://www.windy.com"
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        "focus-ring rounded-xs text-xs text-neutral-7 underline decoration-neutral-5 underline-offset-4 hover:decoration-neutral-10",
        className,
      )}
    >
      {m.webcams_windy_credit()}
    </a>
  );
}

function EmbedPlayer({ cam }: { cam: PlaceWebcam }) {
  if (!cam.embedUrl) return null;
  const provider = cam.attribution || providerLabel(cam.provider);
  const directUrl = cam.sourceUrl ?? cam.pageUrl;
  const directProvider = cam.sourceName ?? provider;
  return (
    <div className="grid min-w-0 gap-xs">
      <div className="edge relative aspect-video w-full overflow-hidden rounded-(--radius-s) bg-neutral-2 [--edge-color:var(--neutral-4)]">
        <iframe
          key={cam.id}
          src={cam.embedUrl}
          title={cam.name}
          loading="lazy"
          allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
          allowFullScreen
          referrerPolicy="no-referrer-when-downgrade"
          sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
          className="size-full border-0"
        />
      </div>
      <div className="flex min-w-0 items-center justify-between gap-s">
        <div className="flex min-w-0 items-center gap-xs">
          {cam.provider === "windy" ? (
            <WindyCreditLink className="min-w-0 truncate" />
          ) : provider !== directProvider ? (
            <span className="min-w-0 truncate text-xs text-neutral-7">{provider}</span>
          ) : null}
          <Badge variant={cam.live ? "success" : "neutral"} className="shrink-0">
            {cam.live ? m.webcams_live() : m.webcams_timelapse()}
          </Badge>
        </div>
        <a
          href={directUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={m.webcams_open_source({ provider: directProvider })}
          className="focus-ring inline-flex shrink-0 items-center gap-xxs rounded-xs text-xs font-medium text-neutral-7 transition-colors duration-(--motion-duration) ease-theme hover:text-neutral-10"
        >
          <span>{directProvider}</span>
          <ExternalLinkIcon aria-hidden className="size-3.5 shrink-0" />
        </a>
      </div>
    </div>
  );
}

function ExternalWebcamRow({ cam }: { cam: PlaceWebcam }) {
  const provider = cam.attribution || providerLabel(cam.provider);
  const distance =
    !cam.direct && cam.distanceKm !== null && cam.distanceKm >= 0.3
      ? m.webcams_distance({ distance: formatDistance(cam.distanceKm, 1) })
      : null;
  return (
    <li>
      <a
        href={cam.pageUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="focus-ring edge flex items-center gap-s rounded-(--radius-s) bg-neutral-2 px-s py-xs outline-none transition-colors duration-(--motion-duration) ease-theme hover:bg-neutral-3 [--edge-color:var(--neutral-4)]"
      >
        <VideoCameraIcon aria-hidden className="size-4 shrink-0 text-neutral-7" />
        <div className="grid min-w-0 flex-1 gap-0.5">
          <span className="truncate text-s font-medium text-neutral-10">{cam.name}</span>
          {distance && <span className="text-xs text-neutral-7">{distance}</span>}
        </div>
        <span className="flex shrink-0 items-center gap-xxs text-xs font-medium text-neutral-7">
          {provider}
          <ExternalLinkIcon aria-hidden className="size-3.5" />
        </span>
      </a>
    </li>
  );
}

export function WebcamsSection({ webcams }: { webcams: Loadable<PlaceWebcamsAnswer> | undefined }) {
  const list = webcams?.data?.webcams ?? [];
  const { embeds, links } = partitionWebcams(list);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    setSelectedId(null);
  }, [embeds[0]?.id]);

  if (!webcams || webcams.isError) return null;

  if (webcams.isPending && !webcams.data) {
    return (
      <section className="grid min-w-0 gap-s">
        <Skeleton className="h-(--line-m) w-1/4 rounded-(--radius-xs)" />
        <Skeleton className="aspect-video w-full rounded-(--radius-s)" />
      </section>
    );
  }

  if (list.length === 0) return null;

  const activeEmbed = embeds.find((cam) => cam.id === selectedId) ?? embeds[0];

  return (
    <section className="grid min-w-0 gap-s" aria-label={m.webcams_title()}>
      <div className="flex min-w-0 items-baseline justify-between gap-s">
        <h3 className="shrink-0 font-medium">{m.webcams_title()}</h3>
        {embeds.length === 1 && activeEmbed && (
          <span className="min-w-0 truncate text-xs text-neutral-7">{activeEmbed.name}</span>
        )}
      </div>

      {activeEmbed && (
        <div className="grid min-w-0 gap-s">
          {embeds.length > 1 && (
            <div
              className="-mx-m flex min-w-0 gap-xs overflow-x-auto overscroll-x-contain px-m [scrollbar-width:none] sm:-mx-l sm:px-l"
              role="tablist"
              aria-label={m.webcams_title()}
            >
              {embeds.map((cam) => {
                const isSelected = cam.id === activeEmbed.id;
                return (
                  <button
                    key={cam.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setSelectedId(cam.id)}
                    className={chipClass}
                  >
                    {cam.name}
                  </button>
                );
              })}
            </div>
          )}
          <EmbedPlayer cam={activeEmbed} />
        </div>
      )}

      {links.length > 0 && (
        <div className="grid min-w-0 gap-xs">
          {embeds.length > 0 && (
            <p className="text-xs font-medium text-neutral-7">{m.webcams_external_heading()}</p>
          )}
          <ul className="grid min-w-0 gap-xs">
            {links.map((cam) => (
              <ExternalWebcamRow key={cam.id} cam={cam} />
            ))}
          </ul>
        </div>
      )}

      {webcams.data?.attribution.windy && activeEmbed?.provider !== "windy" && (
        <p>
          <WindyCreditLink />
        </p>
      )}
    </section>
  );
}
