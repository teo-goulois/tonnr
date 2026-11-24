import {
  classifyWebcamUrl,
  isSafeHttpsUrl,
  LINK_ONLY_PROVIDERS,
  WEBCAM_MODES,
  type WebcamMode,
} from "@repo/config/webcams";
import { Badge } from "@repo/ui/components/ui/badge";
import { Button } from "@repo/ui/components/ui/button";
import { Dialog, DialogPopup, DialogTitle } from "@repo/ui/components/ui/dialog";
import { Skeleton } from "@repo/ui/components/ui/skeleton";
import { ToggleGroupItem } from "@repo/ui/components/ui/toggle-group";
import { useAppForm } from "@repo/ui/hooks/form/form";
import { ExternalLinkIcon, PlusIcon, TrashIcon, VideoCameraIcon } from "@repo/ui/icon";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { z } from "zod";

import { m } from "@/paraglide/messages.js";
import { client, orpc } from "@/utils/orpc";

// Operator management of curated surf webcams: authorized embeds (YouTube Live, Skaping,
// municipalities) and external links (GoSurf, Viewsurf, Surfline). Decision 082.

function AddWebcamDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="w-full max-w-lg gap-l p-l">
        <DialogTitle>{m.webcams_add()}</DialogTitle>
        <AddWebcamForm onOpenChange={onOpenChange} />
      </DialogPopup>
    </Dialog>
  );
}

function AddWebcamForm({ onOpenChange }: { onOpenChange: (open: boolean) => void }) {
  const queryClient = useQueryClient();
  const create = useMutation({
    mutationFn: (input: Parameters<typeof client.v1.webcams.create>[0]) =>
      client.v1.webcams.create(input),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: orpc.v1.webcams.key() });
      toast.success(m.webcams_created());
      onOpenChange(false);
    },
    onError: (error) => toast.error(error.message),
  });

  const form = useAppForm({
    defaultValues: {
      name: "",
      pageUrl: "",
      embedUrl: "",
      mode: "link" as WebcamMode,
      attribution: "",
      latitude: "",
      longitude: "",
      breakId: "",
    },
    onSubmit: async ({ value }) => {
      const classified = classifyWebcamUrl(value.pageUrl);
      const provider = classified?.provider ?? "custom";
      const mode: WebcamMode = LINK_ONLY_PROVIDERS.has(provider) ? "link" : value.mode;
      await create
        .mutateAsync({
          name: value.name.trim(),
          pageUrl: value.pageUrl.trim(),
          embedUrl: mode === "embed" && value.embedUrl.trim() ? value.embedUrl.trim() : undefined,
          provider,
          mode,
          attribution: value.attribution.trim() || undefined,
          latitude: Number(value.latitude),
          longitude: Number(value.longitude),
          breakId: value.breakId.trim() || null,
        })
        .catch(() => {});
    },
    validators: {
      onSubmit: z.object({
        name: z.string().trim().min(1).max(120),
        pageUrl: z
          .string()
          .trim()
          .refine((url) => isSafeHttpsUrl(url), "HTTPS URL required"),
        embedUrl: z
          .string()
          .trim()
          .refine((url) => url === "" || isSafeHttpsUrl(url), "HTTPS URL required"),
        mode: z.enum(WEBCAM_MODES),
        attribution: z.string().trim().max(120),
        latitude: z
          .string()
          .trim()
          .refine((raw) => {
            const n = Number(raw);
            return raw !== "" && Number.isFinite(n) && n >= -90 && n <= 90;
          }, "Latitude between -90 and 90"),
        longitude: z
          .string()
          .trim()
          .refine((raw) => {
            const n = Number(raw);
            return raw !== "" && Number.isFinite(n) && n >= -180 && n <= 180;
          }, "Longitude between -180 and 180"),
        breakId: z.string().trim().max(128),
      }),
    },
  });

  function applyUrlHints(url: string) {
    const classified = classifyWebcamUrl(url);
    if (!classified) return;
    form.setFieldValue("mode", classified.mode);
    form.setFieldValue("embedUrl", classified.embedUrl ?? "");
    if (!form.state.values.attribution.trim()) {
      form.setFieldValue("attribution", classified.attribution);
    }
  }

  return (
    <form.AppForm>
      <form.Form className="flex flex-col gap-m">
        <form.AppField name="name">
          {(field) => <field.Input label={m.webcams_field_name()} autoComplete="off" autoFocus />}
        </form.AppField>

        <form.AppField
          name="pageUrl"
          listeners={{
            onBlur: ({ value }) => applyUrlHints(value),
          }}
        >
          {(field) => (
            <field.Input
              label={m.webcams_field_page_url()}
              description={m.webcams_link_only_hint()}
              placeholder="https://gosurf.fr/... or https://www.youtube.com/watch?v=..."
              autoComplete="off"
            />
          )}
        </form.AppField>

        <form.AppField name="mode">
          {(field) => (
            <field.Choice label={m.webcams_field_mode()}>
              <ToggleGroupItem value="embed">{m.webcams_mode_embed()}</ToggleGroupItem>
              <ToggleGroupItem value="link">{m.webcams_mode_link()}</ToggleGroupItem>
            </field.Choice>
          )}
        </form.AppField>

        <form.AppField name="embedUrl">
          {(field) => (
            <field.Input
              label={m.webcams_field_embed_url()}
              placeholder="https://www.youtube-nocookie.com/embed/..."
              autoComplete="off"
            />
          )}
        </form.AppField>

        <div className="grid grid-cols-2 gap-s">
          <form.AppField name="latitude">
            {(field) => (
              <field.Input
                label={m.webcams_field_latitude()}
                inputMode="decimal"
                placeholder="43.4832"
                autoComplete="off"
              />
            )}
          </form.AppField>
          <form.AppField name="longitude">
            {(field) => (
              <field.Input
                label={m.webcams_field_longitude()}
                inputMode="decimal"
                placeholder="-1.5586"
                autoComplete="off"
              />
            )}
          </form.AppField>
        </div>

        <div className="grid grid-cols-2 gap-s">
          <form.AppField name="attribution">
            {(field) => (
              <field.Input
                label={m.webcams_field_attribution()}
                placeholder="GoSurf / YouTube / Skaping"
                autoComplete="off"
              />
            )}
          </form.AppField>
          <form.AppField name="breakId">
            {(field) => <field.Input label={m.webcams_field_break_id()} autoComplete="off" />}
          </form.AppField>
        </div>

        <div className="flex justify-end gap-xs">
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            {m.cancel()}
          </Button>
          <form.SubmitButton>{m.webcams_save()}</form.SubmitButton>
        </div>
      </form.Form>
    </form.AppForm>
  );
}

export function WebcamsPage() {
  const queryClient = useQueryClient();
  const [adding, setAdding] = useState(false);

  const list = useQuery(orpc.v1.webcams.list.queryOptions({ input: {} }));
  const toggleStatus = useMutation({
    mutationFn: (cam: { id: string; status: "active" | "hidden" }) =>
      client.v1.webcams.update({
        id: cam.id,
        status: cam.status === "active" ? "hidden" : "active",
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: orpc.v1.webcams.key() });
      toast.success(m.webcams_updated());
    },
    onError: (error) => toast.error(error.message),
  });
  const remove = useMutation({
    mutationFn: (id: string) => client.v1.webcams.remove({ id }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: orpc.v1.webcams.key() });
      toast.success(m.webcams_deleted());
    },
    onError: (error) => toast.error(error.message),
  });

  const webcams = list.data?.webcams ?? [];

  return (
    <div className="grid gap-l">
      <div className="flex flex-wrap items-center justify-between gap-s">
        <div className="flex flex-wrap items-center gap-s">
          <h1 className="text-l font-medium">{m.webcams_heading()}</h1>
          {list.data && (
            <Badge variant={list.data.windyConfigured ? "success" : "neutral"}>
              {list.data.windyConfigured ? m.webcams_windy_on() : m.webcams_windy_off()}
            </Badge>
          )}
        </div>
        <Button onClick={() => setAdding(true)}>
          <PlusIcon data-slot="icon" aria-hidden />
          {m.webcams_add()}
        </Button>
      </div>

      {list.isLoading ? (
        <div className="grid gap-s">
          <Skeleton className="h-14 rounded-(--radius-s)" />
          <Skeleton className="h-14 rounded-(--radius-s)" />
        </div>
      ) : webcams.length === 0 ? (
        <p className="text-s text-neutral-7">{m.webcams_empty()}</p>
      ) : (
        <ul className="grid gap-xs">
          {webcams.map((cam) => (
            <li
              key={cam.id}
              className="edge flex flex-wrap items-center justify-between gap-s rounded-(--radius-s) bg-neutral-2 px-m py-s [--edge-color:var(--neutral-4)]"
            >
              <div className="flex min-w-0 flex-1 items-start gap-s">
                <VideoCameraIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-neutral-7" />
                <div className="grid min-w-0 gap-xxs">
                  <div className="flex flex-wrap items-center gap-xs">
                    <span className="truncate font-medium">{cam.name}</span>
                    <Badge variant={cam.mode === "embed" ? "success" : "neutral"}>
                      {cam.mode === "embed" ? m.webcams_mode_embed() : m.webcams_mode_link()}
                    </Badge>
                    <Badge variant={cam.status === "active" ? "success" : "warning"}>
                      {cam.status === "active"
                        ? m.webcams_status_active()
                        : m.webcams_status_hidden()}
                    </Badge>
                  </div>
                  <p className="truncate text-xs text-neutral-7">
                    {[
                      cam.attribution,
                      cam.breakName ? `Break: ${cam.breakName}` : null,
                      `${cam.latitude.toFixed(4)}, ${cam.longitude.toFixed(4)}`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-xs">
                <a
                  href={cam.pageUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="focus-ring inline-flex size-8 items-center justify-center rounded-(--radius-xs) text-neutral-7 hover:bg-neutral-3 hover:text-neutral-10"
                  aria-label={cam.pageUrl}
                >
                  <ExternalLinkIcon className="size-4" aria-hidden />
                </a>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={toggleStatus.isPending}
                  onClick={() => toggleStatus.mutate({ id: cam.id, status: cam.status })}
                >
                  {cam.status === "active" ? m.webcams_hide() : m.webcams_show()}
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={m.webcams_delete()}
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(cam.id)}
                >
                  <TrashIcon data-slot="icon" aria-hidden />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <AddWebcamDialog open={adding} onOpenChange={setAdding} />
    </div>
  );
}
