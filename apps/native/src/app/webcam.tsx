import { isSafeHttpsUrl } from "@repo/config/webcams";
import { ExternalLinkIcon, XIcon } from "@repo/ui/icon";
import { router, useLocalSearchParams } from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";

import { Glyph } from "@/components/shared/glyph";
import { Text } from "@/components/ui/text";
import { useTheme } from "@/lib/theme";
import { m } from "@/paraglide/messages";

// Fullscreen modal player for an authorized embedded surf webcam: decision 082.

export default function WebcamScreen() {
  const params = useLocalSearchParams<{
    url?: string;
    pageUrl?: string;
    name?: string;
    provider?: string;
  }>();
  const { colors, space } = useTheme();
  const insets = useSafeAreaInsets();
  const [failed, setFailed] = useState(false);

  const embedUrl = typeof params.url === "string" && isSafeHttpsUrl(params.url) ? params.url : null;
  const pageUrl =
    typeof params.pageUrl === "string" && isSafeHttpsUrl(params.pageUrl) ? params.pageUrl : null;
  const title = typeof params.name === "string" ? params.name : m.webcams_title();
  const provider = typeof params.provider === "string" ? params.provider : "Web";

  return (
    <View style={{ flex: 1, backgroundColor: "#000000" }}>
      <StatusBar style="light" />
      <View
        style={{
          paddingTop: insets.top + space.xs,
          paddingHorizontal: space.m,
          paddingBottom: space.xs,
          flexDirection: "row",
          alignItems: "center",
          gap: space.s,
          backgroundColor: "#000000",
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={m.action_close()}
          onPress={() => router.back()}
          hitSlop={10}
          style={{ padding: space.xxs }}
        >
          <Glyph icon={XIcon} size={20} color="#ffffff" />
        </Pressable>
        <Text size="s" weight="medium" numberOfLines={1} style={{ flex: 1, color: "#ffffff" }}>
          {title}
        </Text>
        {pageUrl ? (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={m.webcams_open_source({ provider })}
            onPress={() => void WebBrowser.openBrowserAsync(pageUrl)}
            hitSlop={10}
            style={{ padding: space.xxs }}
          >
            <Glyph icon={ExternalLinkIcon} size={18} color="#ffffff" />
          </Pressable>
        ) : null}
      </View>

      <View style={{ flex: 1, paddingBottom: insets.bottom }}>
        {!embedUrl || failed ? (
          <View
            style={{
              flex: 1,
              alignItems: "center",
              justifyContent: "center",
              padding: space.l,
              gap: space.m,
            }}
          >
            <Text size="s" style={{ color: "#ffffff", textAlign: "center" }}>
              {m.webcams_load_failed()}
            </Text>
            {pageUrl ? (
              <Pressable
                accessibilityRole="link"
                onPress={() => void WebBrowser.openBrowserAsync(pageUrl)}
                style={{
                  paddingHorizontal: space.m,
                  paddingVertical: space.xs,
                  borderRadius: 999,
                  backgroundColor: colors["neutral-9"],
                }}
              >
                <Text size="s" weight="medium" style={{ color: colors["neutral-1"] }}>
                  {m.webcams_open_source({ provider })}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          <WebView
            source={{ uri: embedUrl }}
            originWhitelist={["https://*"]}
            allowsInlineMediaPlayback
            allowsFullscreenVideo
            mediaPlaybackRequiresUserAction={false}
            javaScriptEnabled
            domStorageEnabled
            setSupportMultipleWindows={false}
            startInLoadingState
            renderLoading={() => (
              <View
                style={{
                  position: "absolute",
                  inset: 0,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: "#000000",
                }}
              >
                <ActivityIndicator color="#ffffff" />
              </View>
            )}
            onError={() => setFailed(true)}
            onHttpError={() => setFailed(true)}
            style={{ flex: 1, backgroundColor: "#000000" }}
          />
        )}
      </View>
    </View>
  );
}
