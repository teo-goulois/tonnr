import { Link } from "@tanstack/react-router";
import { APP_NAME, APP_SCHEME } from "@repo/config/app";
import { buttonVariants } from "@repo/ui/components/ui/button";
import { AppsFillDuoIcon, ArrowRightIcon, ArrowUpRightIcon } from "@repo/ui/icon";
import { cn } from "@repo/ui/lib/utils";

import { WAVE_HEIGHT_SCALE, scaleColor } from "@/lib/sea-scales";
import { m } from "@/paraglide/messages.js";

import { Card, Tile, Woven, column, ruled } from "./landing-parts";

/** Self-signup Google Group linked to the Google Play Closed Testing track (`alpha`). */
export const ANDROID_BETA_GROUP_URL = "https://groups.google.com/g/tonnr-android-beta";

/** Web opt-in address of the Google Play closed test for `APP_SCHEME`. */
export const ANDROID_PLAY_OPT_IN_URL = `https://play.google.com/apps/testing/${APP_SCHEME}`;

/** Play Store listing address for `APP_SCHEME`, once the tester has opted in. */
export const ANDROID_PLAY_STORE_URL = `https://play.google.com/store/apps/details?id=${APP_SCHEME}`;

/**
 * `/android`: self-signup page for the Android closed test on Google Play. Testers join the
 * public Google Group with their Play Store Google account, then opt in and install from Google
 * Play. No email is collected by the site.
 */
export function AndroidBetaPage() {
  return (
    <section className={`${column} grid gap-xl pt-xl lg:pt-xxl`}>
      <div className="max-w-3xl">
        <h1 className="text-l font-medium text-balance lg:text-xl">
          <Woven
            say={(marks) => m.android_beta_title({ name: APP_NAME, ...marks })}
            words={{
              android: (
                <>
                  <Tile color={scaleColor(WAVE_HEIGHT_SCALE, 2)} className="mr-[0.2em]">
                    <AppsFillDuoIcon />
                  </Tile>
                  Android
                </>
              ),
            }}
          />
          <span className="text-neutral-7"> {m.android_beta_more()}</span>
        </h1>
      </div>

      <ol className="grid gap-m md:grid-cols-2">
        <li className="flex">
          <Card className="flex w-full flex-col justify-between gap-l">
            <div className="grid gap-xs">
              <p className="font-mono text-s text-neutral-7 tabular-nums" aria-hidden>
                01
              </p>
              <h2 className="text-l font-medium">{m.android_beta_step1_title()}</h2>
              <p className="text-neutral-7">{m.android_beta_step1_body()}</p>
            </div>
            <div className="flex flex-wrap items-center gap-s">
              <a
                href={ANDROID_BETA_GROUP_URL}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(buttonVariants(), "rounded-full")}
              >
                {m.android_beta_step1_action()}
                <ArrowUpRightIcon data-slot="icon" aria-hidden />
              </a>
            </div>
          </Card>
        </li>

        <li className="flex">
          <Card className="flex w-full flex-col justify-between gap-l">
            <div className="grid gap-xs">
              <p className="font-mono text-s text-neutral-7 tabular-nums" aria-hidden>
                02
              </p>
              <h2 className="text-l font-medium">{m.android_beta_step2_title()}</h2>
              <p className="text-neutral-7">{m.android_beta_step2_body({ name: APP_NAME })}</p>
            </div>
            <div className="flex flex-wrap items-center gap-s">
              <a
                href={ANDROID_PLAY_OPT_IN_URL}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(buttonVariants(), "rounded-full")}
              >
                {m.android_beta_step2_action()}
                <ArrowUpRightIcon data-slot="icon" aria-hidden />
              </a>
              <a
                href={ANDROID_PLAY_STORE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(buttonVariants({ variant: "secondary" }), "rounded-full")}
              >
                {m.android_beta_step2_store()}
                <ArrowUpRightIcon data-slot="icon" aria-hidden />
              </a>
            </div>
          </Card>
        </li>
      </ol>

      <div className={`${ruled} grid gap-l pt-xl md:grid-cols-3`}>
        <div className="grid content-start gap-xs">
          <h2 className="font-medium">{m.android_beta_keep_title()}</h2>
          <p className="text-s text-neutral-7">{m.android_beta_keep_body()}</p>
        </div>

        <div className="grid content-start gap-xs">
          <h2 className="font-medium">{m.android_beta_unavailable_title()}</h2>
          <p className="text-s text-neutral-7">{m.android_beta_unavailable_body()}</p>
        </div>

        <div className="grid content-start gap-xs">
          <h2 className="font-medium">{m.android_beta_feedback_title()}</h2>
          <p className="text-s text-neutral-7">{m.android_beta_feedback_body()}</p>
          <p className="pt-xs">
            <Link
              to="/contact"
              search={{ topic: "bug" }}
              className="group/bug focus-ring inline-flex items-center gap-xs rounded-xs text-s font-medium text-neutral-10 underline decoration-neutral-5 underline-offset-4 transition-[text-decoration-color] duration-(--motion-duration) hover:decoration-neutral-10"
            >
              {m.android_beta_feedback_action()}
              <ArrowRightIcon
                aria-hidden
                className="size-3.5 transition-[translate] duration-(--motion-duration) ease-theme group-hover/bug:translate-x-0.5 motion-reduce:transition-none"
              />
            </Link>
          </p>
        </div>
      </div>
    </section>
  );
}
