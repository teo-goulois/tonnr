import { buildWebcamCoverage, type WebcamCoverage } from "@repo/client/webcams/types";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { useAccount } from "@/lib/account";
import { orpc } from "@/utils/orpc";

// Nearby and curated webcams for a break or a private spot on phones, plus active webcam
// positions in the visible map viewport: decision 082.

const STALE_MS = 5 * 60 * 1000;
const AREA_STALE_MS = 30 * 60 * 1000;

export function usePlaceWebcams(kind: "break" | "spot", id: string | undefined) {
  const { userId } = useAccount();
  const input = kind === "break" ? { breakId: id ?? "" } : { spotId: id ?? "" };
  return useQuery(
    orpc.v1.webcams.forPlace.queryOptions({
      input,
      queryKey: [...orpc.v1.webcams.forPlace.queryKey({ input }), userId],
      enabled: Boolean(id),
      staleTime: STALE_MS,
      retry: false,
      meta: { quiet: true },
    }),
  );
}

export function useAreaWebcams(bbox: string, enabled: boolean): WebcamCoverage | null {
  const query = useQuery(
    orpc.v1.webcams.inArea.queryOptions({
      input: { bbox },
      enabled: enabled && bbox.length > 0,
      placeholderData: keepPreviousData,
      staleTime: AREA_STALE_MS,
      retry: false,
      meta: { quiet: true },
    }),
  );
  return useMemo(() => buildWebcamCoverage(query.data), [query.data]);
}
