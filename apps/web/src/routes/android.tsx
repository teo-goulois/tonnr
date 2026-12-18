import { createFileRoute } from "@tanstack/react-router";
import { APP_NAME } from "@repo/config/app";

import { AndroidBetaPage } from "@/components/landing/landing-android";
import { LandingFooter } from "@/components/landing/landing-footer";
import { LandingHeader } from "@/components/landing/landing-header";
import { pageLinks, pageMeta } from "@/lib/public-pages";
import { siteOrigin } from "@/lib/site";
import { m } from "@/paraglide/messages.js";

export const Route = createFileRoute("/android")({
  loader: () => ({ site: siteOrigin() }),
  head: ({ loaderData }) => {
    const site = loaderData?.site ?? "";
    return {
      meta: pageMeta(site, "/android", {
        title: `${APP_NAME} — ${m.android_beta_meta_title()}`,
        description: m.android_beta_meta_description({ name: APP_NAME }),
      }),
      links: pageLinks(site, "/android"),
    };
  },
  component: AndroidBeta,
});

function AndroidBeta() {
  return (
    <div className="flex min-h-svh flex-col">
      <LandingHeader />
      <main className="flex-1">
        <AndroidBetaPage />
      </main>
      <LandingFooter />
    </div>
  );
}
