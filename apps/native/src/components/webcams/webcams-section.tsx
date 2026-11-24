import { partitionWebcams, type PlaceWebcam, providerLabel } from "@repo/client/webcams/types";
import { ExternalLinkIcon, MaximizeIcon, VideoCameraIcon } from "@repo/ui/icon";
import { router } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { WebView } from "react-native-webview";

import { Glyph } from "@/components/shared/glyph";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Chip, ChipRow } from "@/components/ui/chip";
import { edge } from "@/components/ui/edge";
import { feel } from "@/components/ui/haptics";
import { Loading, Skeleton } from "@/components/ui/skeleton";
import { Text } from "@/components/ui/text";
import { useTheme } from "@/lib/theme";
import { formatDistance } from "@/lib/units";
import { m } from "@/paraglide/messages";

import { usePlaceWebcams } from "./use-webcams";

// Live and timelapse surf webcams for a break or private spot on phones: inline WebView for
// authorized embeds (Windy, YouTube Live, Skaping, etc.) and external browser links for sources
// whose terms forbid framing (GoSurf, Viewsurf, Surfline). Decision 082.

function EmbedCard({ cam }: { cam: PlaceWebcam }) {
  const { colors, space, radius } = useTheme();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [cam.id]);

  if (!cam.embedUrl) return null;
  const provider = cam.attribution || providerLabel(cam.provider);
  const directUrl = cam.sourceUrl ?? cam.pageUrl;
  const directProvider = cam.sourceName ?? provider;

  const openFullscreen = () => {
    feel("select");
    router.push({
      pathname: "/webcam",
      params: {
        url: cam.embedUrl ?? "",
        pageUrl: directUrl,
        name: cam.name,
        provider: directProvider,
      },
    });
  };

  const openSource = () => {
    feel("select");
    void WebBrowser.openBrowserAsync(directUrl);
  };

  return (
    <View style={{ gap: space.xs }}>
      <View
        style={[
          {
            width: "100%",
            aspectRatio: 16 / 9,
            borderRadius: radius.s,
            borderCurve: "continuous",
            overflow: "hidden",
            backgroundColor: colors["neutral-2"],
          },
          edge(colors["neutral-4"], { inset: true }),
        ]}
      >
        {failed ? (
          <View
            style={{
              flex: 1,
              alignItems: "center",
              justifyContent: "center",
              padding: space.m,
              gap: space.s,
            }}
          >
            <Text size="s" tone="muted" style={{ textAlign: "center" }}>
              {m.webcams_load_failed()}
            </Text>
            <Button variant="secondary" size="xs" icon={ExternalLinkIcon} onPress={openSource}>
              {m.webcams_open_source({ provider: directProvider })}
            </Button>
          </View>
        ) : (
          <WebView
            key={cam.id}
            source={{ uri: cam.embedUrl }}
            originWhitelist={["https://*"]}
            allowsInlineMediaPlayback
            allowsFullscreenVideo
            mediaPlaybackRequiresUserAction={false}
            javaScriptEnabled
            domStorageEnabled
            scrollEnabled={false}
            setSupportMultipleWindows={false}
            startInLoadingState
            renderLoading={() => (
              <View
                style={{
                  position: "absolute",
                  inset: 0,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: colors["neutral-2"],
                }}
              >
                <ActivityIndicator color={colors["neutral-7"]} />
              </View>
            )}
            onError={() => setFailed(true)}
            onHttpError={() => setFailed(true)}
            style={{ flex: 1, backgroundColor: colors["neutral-2"] }}
          />
        )}
      </View>

      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: space.xs,
        }}
      >
        <View
          style={{
            flex: 1,
            minWidth: 0,
            flexDirection: "row",
            alignItems: "center",
            gap: space.xs,
          }}
        >
          {cam.provider === "windy" ? (
            <Pressable
              accessibilityRole="link"
              onPress={() => void WebBrowser.openBrowserAsync("https://www.windy.com")}
              hitSlop={6}
              style={{ flexShrink: 1 }}
            >
              <Text
                size="xs"
                tone="muted"
                numberOfLines={1}
                style={{ textDecorationLine: "underline" }}
              >
                {m.webcams_windy_credit()}
              </Text>
            </Pressable>
          ) : provider !== directProvider ? (
            <Text size="xs" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>
              {provider}
            </Text>
          ) : null}
          <Badge tone={cam.live ? "success" : "neutral"}>
            {cam.live ? m.webcams_live() : m.webcams_timelapse()}
          </Badge>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.xs }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={m.webcams_open_fullscreen()}
            onPress={openFullscreen}
            hitSlop={8}
            style={({ pressed }) => ({
              padding: space.xxs,
              opacity: pressed ? 0.6 : 1,
            })}
          >
            <Glyph icon={MaximizeIcon} size={16} color={colors["neutral-7"]} />
          </Pressable>
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={m.webcams_open_source({ provider: directProvider })}
            onPress={openSource}
            hitSlop={8}
            style={({ pressed }) => ({
              flexDirection: "row",
              alignItems: "center",
              gap: space.xxs,
              padding: space.xxs,
              opacity: pressed ? 0.6 : 1,
            })}
          >
            <Text size="xs" weight="medium" tone="muted">
              {directProvider}
            </Text>
            <Glyph icon={ExternalLinkIcon} size={14} color={colors["neutral-7"]} />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

function ExternalRow({ cam }: { cam: PlaceWebcam }) {
  const { colors, space, radius } = useTheme();
  const provider = cam.attribution || providerLabel(cam.provider);
  const distance =
    !cam.direct && cam.distanceKm !== null && cam.distanceKm >= 0.3
      ? m.webcams_distance({ distance: formatDistance(cam.distanceKm, 1) })
      : null;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${cam.name}, ${m.webcams_open_source({ provider })}`}
      onPress={() => {
        feel("select");
        void WebBrowser.openBrowserAsync(cam.pageUrl);
      }}
      style={({ pressed }) => [
        {
          flexDirection: "row",
          alignItems: "center",
          gap: space.s,
          paddingHorizontal: space.s,
          paddingVertical: space.xs,
          borderRadius: radius.s,
          borderCurve: "continuous",
          backgroundColor: pressed ? colors["neutral-3"] : colors["neutral-2"],
        },
        edge(colors["neutral-4"], { inset: true }),
      ]}
    >
      <Glyph icon={VideoCameraIcon} size={16} color={colors["neutral-7"]} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text size="s" weight="medium" numberOfLines={1}>
          {cam.name}
        </Text>
        {distance ? (
          <Text size="xs" tone="muted" numberOfLines={1}>
            {distance}
          </Text>
        ) : null}
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.xxs }}>
        <Text size="xs" weight="medium" tone="muted">
          {provider}
        </Text>
        <Glyph icon={ExternalLinkIcon} size={14} color={colors["neutral-7"]} />
      </View>
    </Pressable>
  );
}

export function WebcamsSection({
  kind,
  id,
  bleed = 0,
}: {
  kind: "break" | "spot";
  id: string;
  bleed?: number;
}) {
  const { space, type } = useTheme();
  const query = usePlaceWebcams(kind, id);
  const list = query.data?.webcams ?? [];
  const { embeds, links } = partitionWebcams(list);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    setSelectedId(null);
  }, [embeds[0]?.id]);

  if (query.isError) return null;

  if (query.isLoading && !query.data) {
    return (
      <Loading>
        <View style={{ gap: space.s }}>
          <Skeleton height={type.m.line} width="32%" />
          <Skeleton height={180} />
        </View>
      </Loading>
    );
  }

  if (list.length === 0) return null;

  const activeEmbed = embeds.find((cam) => cam.id === selectedId) ?? embeds[0];

  return (
    <View style={{ gap: space.s }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "baseline",
          justifyContent: "space-between",
          gap: space.s,
        }}
      >
        <Text weight="medium" accessibilityRole="header">
          {m.webcams_title()}
        </Text>
        {embeds.length === 1 && activeEmbed ? (
          <Text size="xs" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>
            {activeEmbed.name}
          </Text>
        ) : null}
      </View>

      {activeEmbed ? (
        <View style={{ gap: space.xs }}>
          {embeds.length > 1 ? (
            <ChipRow label={m.webcams_title()} bleed={bleed}>
              {embeds.map((cam) => (
                <Chip
                  key={cam.id}
                  label={cam.name}
                  selected={cam.id === activeEmbed.id}
                  onPress={() => setSelectedId(cam.id)}
                />
              ))}
            </ChipRow>
          ) : null}
          <EmbedCard cam={activeEmbed} />
        </View>
      ) : null}

      {links.length > 0 ? (
        <View style={{ gap: space.xs }}>
          {embeds.length > 0 ? (
            <Text size="xs" weight="medium" tone="muted">
              {m.webcams_external_heading()}
            </Text>
          ) : null}
          {links.map((cam) => (
            <ExternalRow key={cam.id} cam={cam} />
          ))}
        </View>
      ) : null}

      {query.data?.attribution.windy && activeEmbed?.provider !== "windy" ? (
        <Pressable
          accessibilityRole="link"
          onPress={() => void WebBrowser.openBrowserAsync("https://www.windy.com")}
        >
          <Text size="xs" tone="muted" style={{ textDecorationLine: "underline" }}>
            {m.webcams_windy_credit()}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
