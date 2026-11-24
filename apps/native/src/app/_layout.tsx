// Intl's plural rules and relative times, which Hermes lacks, before anything writes one.
import "@/lib/intl";
import "@/global.css";
// `localStorage`, as the web has it, kept by SQLite: what the app shares with the web keeps
// what a browser keeps in it the same way.
import "expo-sqlite/localStorage/install";
import "@/lib/i18n";
// The theme that was chosen, put in force before anything is drawn.
import "@/lib/theme";

import { QueryClientProvider } from "@tanstack/react-query";
import { type ErrorBoundaryProps, Stack, ThemeProvider } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { HeroUINativeProvider } from "heroui-native";
import { useEffect } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { Pressable, View } from "react-native";
import { KeyboardProvider } from "react-native-keyboard-controller";

import { opensRaised, standsOver } from "@/components/map/place-route";
import { UploadFailures } from "@/components/media/upload-failures";
import { FOLD_NONE, RAISED } from "@/components/place/fold";
import { ActivitiesListener } from "@/components/shared/activities-listener";
import { PushListener } from "@/components/shared/push-listener";
import { UpdatesOnReturn } from "@/components/shared/updates-on-return";
import { formSheet } from "@/components/ui/sheet-options";
import { Text } from "@/components/ui/text";
import { reportError } from "@/lib/analytics";
import { navigationTheme, useTheme } from "@/lib/theme";
import { m } from "@/paraglide/messages";
import { queryClient } from "@/utils/orpc";
import { WidgetWriter } from "@/widgets/widget-writer";

// Whatever a link opens stands over the tabs, the link that started the app too: a sheet that a
// widget, a Live Activity, a notification or a link of decision 073 opened then has the map to go
// back to once it is saved or closed, and the tabs mount what they run at each start (decision
// 074).
export const unstable_settings = { anchor: "(tabs)" };

/**
 * What the app shows in the place of a screen that stopped as it was drawn, which a store build
 * would otherwise close on, as it closed when Google's mark was drawn: one line and a press that
 * draws it again. It stands in the place of this layout and of its providers, so it draws with the
 * theme alone and React Native's own press. The error itself is in the log, and in a report when
 * the person said yes to them, as the web's boundary reports what it caught (decision 054).
 */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const { colors, space, radius } = useTheme();
  useEffect(() => {
    reportError(error);
  }, [error]);
  return (
    <View
      accessibilityRole="alert"
      style={{
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        gap: space.m,
        padding: space.l,
        backgroundColor: colors["neutral-1"],
      }}
    >
      <Text size="m" style={{ textAlign: "center" }}>
        {m.native_screen_failed()}
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={() => void retry()}
        style={({ pressed }) => ({
          paddingHorizontal: space.m,
          paddingVertical: space.xs,
          borderRadius: radius.s,
          backgroundColor: pressed ? colors["neutral-4"] : colors["neutral-3"],
        })}
      >
        <Text size="m" weight="medium">
          {m.action_retry()}
        </Text>
      </Pressable>
    </View>
  );
}

export default function RootLayout() {
  const { scheme, colors } = useTheme();
  const canvas = colors["cte-canvas"];
  // A sheet as tall as what it holds stands on the theme's ground to its foot, which iOS would
  // otherwise leave to its glass under what it holds.
  const fitSheet = { ...formSheet({ detents: "fit" }), contentStyle: { backgroundColor: canvas } };
  return (
    <QueryClientProvider client={queryClient}>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <KeyboardProvider>
          <HeroUINativeProvider>
            <ThemeProvider value={navigationTheme(scheme)}>
              <PushListener />
              <WidgetWriter />
              <ActivitiesListener />
              <UploadFailures />
              <UpdatesOnReturn />
              {/* The icons of the system's bar in the theme in force, which the screens stand under:
                  Android drew them white over the light map. A screen that draws its own ground
                  sets its own, as the media viewer does. */}
              <StatusBar style={scheme === "dark" ? "light" : "dark"} />
              <Stack screenOptions={{ headerShown: false }}>
                <Stack.Screen name="(tabs)" />
                <Stack.Screen name="create" options={fitSheet} />
                <Stack.Screen name="pause-alert" options={fitSheet} />
                {/* A place pressed on the map opens low, over the map that stays alive under it,
                    and rises to be read: decision 040's two heights. What was chosen anywhere
                    else opens raised, as the web's drawer opens it. The map is never dimmed, and a
                    press on it never closes the sheet, as the web's drawer stands beside the map.
                    There is one, as the web has one panel: a place opened while one is open is
                    given to it (`open-place.ts`). The station nearest a place opens over the
                    place's sheet with one height, raised, and dims what it covers, as the web's
                    second drawer is modal: a swipe down closes it (`standsOver`). */}
                <Stack.Screen
                  name="place/[kind]/[id]"
                  options={({ route }) =>
                    standsOver(route.params)
                      ? formSheet({ detents: [RAISED] })
                      : formSheet({
                          detents: [FOLD_NONE, RAISED],
                          initial: opensRaised(route.params) ? 1 : 0,
                          undimmedUpTo: "last",
                        })
                  }
                />
                <Stack.Screen name="place/save" options={fitSheet} />
                <Stack.Screen name="place/publish" options={fitSheet} />
                <Stack.Screen name="place/move" options={formSheet()} />
                <Stack.Screen name="search" options={formSheet({ detents: [0.94] })} />
                <Stack.Screen name="alert/new" options={formSheet()} />
                <Stack.Screen name="alert/[id]" options={formSheet()} />
                <Stack.Screen name="alert/part" options={fitSheet} />
                <Stack.Screen name="session/new" options={formSheet()} />
                {/* A session in progress, timed while it lasts: decision 074. */}
                <Stack.Screen name="session/live" options={formSheet()} />
                <Stack.Screen name="session/[id]" options={formSheet()} />
                <Stack.Screen name="report/new" options={formSheet()} />
                <Stack.Screen name="spot/new" options={formSheet()} />
                {/* The web's dialog that shares a list, over the saved tab. */}
                <Stack.Screen name="list/share" options={fitSheet} />
                <Stack.Screen name="sign-in" options={formSheet()} />
                <Stack.Screen name="forgot-password" options={formSheet()} />
                <Stack.Screen name="reset-password" options={formSheet()} />
                {/* The web's dialog over the map, which stays under it, dimmed. */}
                <Stack.Screen
                  name="onboarding"
                  options={{ presentation: "transparentModal", animation: "fade" }}
                />
                {/* The question about analytics, the web's dialog over the map too. */}
                <Stack.Screen
                  name="consent"
                  options={{ presentation: "transparentModal", animation: "fade" }}
                />
                <Stack.Screen
                  name="media/[id]"
                  options={{ presentation: "fullScreenModal", animation: "fade" }}
                />
                <Stack.Screen
                  name="webcam"
                  options={{ presentation: "fullScreenModal", animation: "fade" }}
                />
                {/* Development only: each route sends a build for testers or a store to the map. */}
                <Stack.Screen
                  name="design-system"
                  options={{ headerShown: true, headerLargeTitle: true, title: "Design system" }}
                />
                <Stack.Screen
                  name="design-system-sheet"
                  options={formSheet({ detents: [0.6, 1] })}
                />
              </Stack>
            </ThemeProvider>
          </HeroUINativeProvider>
        </KeyboardProvider>
      </GestureHandlerRootView>
    </QueryClientProvider>
  );
}
