import type { Bounds } from "@repo/client/map/view";
import {
  buildWebcamCoverage,
  type PlaceWebcamsAnswer,
  type WebcamCoverage,
} from "@repo/client/webcams/types";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import type { Loadable } from "@/components/viewer/types";
import { orpc } from "@/utils/orpc";

// Nearby and curated webcams for the break or private spot currently open, plus active webcam
// positions in the current map viewport so markers can indicate webcam coverage: decision 082.

const STALE_MS = 5 * 60 * 1000;
const AREA_STALE_MS = 30 * 60 * 1000;

type Target = { kind: "break"; id: string } | { kind: "spot"; id: string } | undefined;

export function usePlaceWebcams(
  target: Target,
  account: string | undefined,
): Loadable<PlaceWebcamsAnswer> {
  const input =
    target?.kind === "break"
      ? { breakId: target.id }
      : target?.kind === "spot"
        ? { spotId: target.id }
        : { breakId: "" };

  const query = useQuery(
    orpc.v1.webcams.forPlace.queryOptions({
      input,
      queryKey: [...orpc.v1.webcams.forPlace.queryKey({ input }), account],
      enabled: target !== undefined,
      staleTime: STALE_MS,
      retry: false,
      meta: { quiet: true },
    }),
  );

  return useMemo(
    () => ({
      data: query.data,
      isPending: query.isLoading,
      isError: query.isError,
    }),
    [query.data, query.isLoading, query.isError],
  );
}

export function useAreaWebcams(bounds: Bounds | null, enabled: boolean): WebcamCoverage | null {
  const query = useQuery(
    orpc.v1.webcams.inArea.queryOptions({
      input: { bbox: bounds?.join(",") ?? "" },
      enabled: enabled && bounds !== null,
      placeholderData: keepPreviousData,
      staleTime: AREA_STALE_MS,
      retry: false,
      meta: { quiet: true },
    }),
  );

  return useMemo(() => buildWebcamCoverage(query.data), [query.data]);
}
