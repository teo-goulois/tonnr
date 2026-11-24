import { createFileRoute } from "@tanstack/react-router";

import { WebcamsPage } from "@/components/webcams/webcams-page";

export const Route = createFileRoute("/_operator/webcams")({
  component: WebcamsPage,
});
