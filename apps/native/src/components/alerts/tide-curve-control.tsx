import type { Range } from "@repo/client/alerts/alert-words";
import {
  TIDE_CURVE_BOX,
  type TideScale,
  heightY,
  metersFromY,
  tideScaleCurvePath,
} from "@repo/client/alerts/tide-scale";
import { TIDE_COLOR } from "@repo/client/sea-scales";
import { useId, useMemo, useRef, useState } from "react";
import { View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Svg, { ClipPath, Defs, G, Line, Path, Rect } from "react-native-svg";

import { edge } from "@/components/ui/edge";
import { feel } from "@/components/ui/haptics";
import { Text } from "@/components/ui/text";
import { formatNumber } from "@/lib/format";
import { useTheme } from "@/lib/theme";
import { heightIn, heightUnit, metersFrom, useUnits } from "@/lib/units";
import { m } from "@/paraglide/messages";

import { rangeWords } from "./words";

// Interactive water-height band over the spot's local spring and neap tide curves, matching the
// web's `TideCurveControl`: drag the top or bottom edge to set max or min, or drag the middle of
// the band to shift both together. Reaching an edge leaves that side open. Decision 031.

const { width: WIDTH, height: HEIGHT, padLeft: PAD_L, padRight: PAD_R } = TIDE_CURVE_BOX;
const PLOT_W = WIDTH - PAD_L - PAD_R;
const BOX_HEIGHT = 152;
const round2 = (value: number) => Math.round(value * 100) / 100;

export function TideCurveControl({
  scale,
  value,
  onChange,
}: {
  scale: TideScale;
  value: Range | undefined;
  onChange: (next: Range | undefined, moving: boolean) => void;
}) {
  const { colors, radius, space } = useTheme();
  const units = useUnits();
  const clipId = useId();
  const [boxWidth, setBoxWidth] = useState(0);

  const minH = useMemo(() => {
    const kept = [value?.min, value?.max].filter((one): one is number => one !== undefined);
    return kept.length > 0 ? Math.min(scale.minHeight, ...kept) : scale.minHeight;
  }, [scale.minHeight, value?.min, value?.max]);
  const maxH = useMemo(() => {
    const kept = [value?.min, value?.max].filter((one): one is number => one !== undefined);
    return kept.length > 0 ? Math.max(scale.maxHeight, ...kept) : scale.maxHeight;
  }, [scale.maxHeight, value?.min, value?.max]);

  const stepM = units.height === "ft" ? metersFrom(0.5) : scale.step;
  const shownMin = value?.min ?? minH;
  const shownMax = value?.max ?? maxH;
  const isSet = value?.min !== undefined || value?.max !== undefined;

  const snapMeters = (meters: number) => {
    if (units.height === "ft") {
      const ft = Math.round(heightIn(meters) * 2) / 2;
      return round2(Math.max(minH, Math.min(maxH, metersFrom(ft))));
    }
    const snapped = Math.round(meters / scale.step) * scale.step;
    return round2(Math.max(minH, Math.min(maxH, snapped)));
  };

  const bounds = { minHeight: minH, maxHeight: maxH, meanHeight: scale.meanHeight };
  const springPath = useMemo(
    () => tideScaleCurvePath(bounds, scale.springRange),
    [minH, maxH, scale.meanHeight, scale.springRange],
  );
  const neapPath = useMemo(
    () => tideScaleCurvePath(bounds, scale.neapRange),
    [minH, maxH, scale.meanHeight, scale.neapRange],
  );

  const yTop = heightY(shownMax, minH, maxH);
  const yBot = heightY(shownMin, minH, maxH);
  const scaleY = BOX_HEIGHT / HEIGHT;
  const topPx = yTop * scaleY;
  const botPx = yBot * scaleY;
  const tooClose = botPx - topPx < 24;
  const topPillTop = Math.max(4, tooClose ? topPx - 18 : topPx - 9);
  const botPillTop = Math.min(BOX_HEIGHT - 22, tooClose ? botPx + 2 : botPx - 9);

  const latest = useRef({ shownMin, shownMax, minH, maxH, stepM, isSet, onChange, snapMeters });
  latest.current = { shownMin, shownMax, minH, maxH, stepM, isSet, onChange, snapMeters };
  const drag = useRef<{
    which: "top" | "bot" | "band";
    startY: number;
    startMin: number;
    startMax: number;
    lastMin: number;
    lastMax: number;
  } | null>(null);

  const emitIfMoved = (nextMin: number, nextMax: number, moving: boolean) => {
    const cur = latest.current;
    const eps = cur.stepM * 0.4;
    const min = nextMin <= cur.minH + eps ? undefined : round2(nextMin);
    const max = nextMax >= cur.maxH - eps ? undefined : round2(nextMax);
    if (drag.current) {
      if (moving && nextMin === drag.current.lastMin && nextMax === drag.current.lastMax) return;
      if (moving) feel("select");
      drag.current.lastMin = nextMin;
      drag.current.lastMax = nextMax;
    }
    if (min === undefined && max === undefined) cur.onChange(undefined, moving);
    else {
      cur.onChange(
        { ...(min === undefined ? {} : { min }), ...(max === undefined ? {} : { max }) },
        moving,
      );
    }
  };

  const pan = usePanGesture({
    minDistance: 0,
    runOnJS: true,
    shouldCancelWhenOutside: false,
    onBegin: (event) => {
      const cur = latest.current;
      const svgY = (event.y / BOX_HEIGHT) * HEIGHT;
      const curTop = heightY(cur.shownMax, cur.minH, cur.maxH);
      const curBot = heightY(cur.shownMin, cur.minH, cur.maxH);
      const dTop = Math.abs(svgY - curTop);
      const dBot = Math.abs(svgY - curBot);
      const insideBand =
        cur.isSet && svgY > curTop + 14 && svgY < curBot - 14 && curBot - curTop > 34;
      const which: "top" | "bot" | "band" = insideBand ? "band" : dTop <= dBot ? "top" : "bot";
      drag.current = {
        which,
        startY: svgY,
        startMin: cur.shownMin,
        startMax: cur.shownMax,
        lastMin: cur.shownMin,
        lastMax: cur.shownMax,
      };
      if (which !== "band") {
        const meters = cur.snapMeters(metersFromY(svgY, cur.minH, cur.maxH));
        if (which === "top") {
          emitIfMoved(cur.shownMin, Math.max(cur.shownMin + cur.stepM, meters), true);
        } else {
          emitIfMoved(Math.min(cur.shownMax - cur.stepM, meters), cur.shownMax, true);
        }
      }
    },
    onUpdate: (event) => {
      const active = drag.current;
      if (!active) return;
      const cur = latest.current;
      const svgY = (event.y / BOX_HEIGHT) * HEIGHT;
      if (active.which === "band") {
        const delta =
          metersFromY(svgY, cur.minH, cur.maxH) - metersFromY(active.startY, cur.minH, cur.maxH);
        const span = active.startMax - active.startMin;
        const clampedMin = Math.max(
          cur.minH,
          Math.min(cur.maxH - span, cur.snapMeters(active.startMin + delta)),
        );
        emitIfMoved(clampedMin, Math.min(cur.maxH, round2(clampedMin + span)), true);
        return;
      }
      const meters = cur.snapMeters(metersFromY(svgY, cur.minH, cur.maxH));
      if (active.which === "top") {
        emitIfMoved(active.startMin, Math.max(active.startMin + cur.stepM, meters), true);
      } else {
        emitIfMoved(Math.min(active.startMax - cur.stepM, meters), active.startMax, true);
      }
    },
    onFinalize: () => {
      const active = drag.current;
      if (!active) return;
      const { lastMin, lastMax } = active;
      drag.current = null;
      emitIfMoved(lastMin, lastMax, false);
    },
  });

  const fmtTick = (meters: number) => `${formatNumber(heightIn(meters), 1)}${heightUnit()}`;
  const fmtPill = (meters: number) => `${formatNumber(heightIn(meters), 1)} ${heightUnit()}`;
  const ticks = [maxH, (minH + maxH) / 2, minH];
  const leftFrac = PAD_L / WIDTH;

  return (
    <View style={{ gap: space.xxs }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "baseline",
          justifyContent: "space-between",
          gap: space.xs,
        }}
      >
        <Text size="xs" tone="muted">
          {m.alert_tide_water_height()}
        </Text>
        <Text size="xs" weight="medium" numeric>
          {isSet && value ? rangeWords("tideHeightMeters", value) : m.alert_tide_water_any()}
        </Text>
      </View>

      <GestureDetector gesture={pan}>
        <View
          accessible
          accessibilityLabel={m.alert_tide_water_height()}
          onLayout={(event) => setBoxWidth(event.nativeEvent.layout.width)}
          style={[
            {
              height: BOX_HEIGHT,
              borderRadius: radius.xs,
              borderCurve: "continuous",
              backgroundColor: colors["neutral-2"],
              overflow: "hidden",
            },
            edge(colors["neutral-4"]),
          ]}
        >
          <Svg
            width="100%"
            height="100%"
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            preserveAspectRatio="none"
          >
            {ticks.map((meters, idx) => {
              const y = heightY(meters, minH, maxH);
              return (
                // Three ticks: max, mid, min.
                // oxlint-disable-next-line react/no-array-index-key
                <Line
                  key={idx}
                  x1={PAD_L}
                  x2={WIDTH - PAD_R}
                  y1={y}
                  y2={y}
                  stroke={colors["neutral-4"]}
                  strokeDasharray="2 3"
                />
              );
            })}

            <Path
              d={springPath}
              fill="none"
              stroke={colors["neutral-6"]}
              strokeOpacity={0.5}
              strokeWidth={1.75}
            />
            <Path
              d={neapPath}
              fill="none"
              stroke={colors["neutral-6"]}
              strokeOpacity={0.5}
              strokeWidth={1.5}
              strokeDasharray="4 3"
            />

            <Rect
              x={PAD_L}
              y={yTop}
              width={PLOT_W}
              height={Math.max(4, yBot - yTop)}
              fill={TIDE_COLOR}
              fillOpacity={isSet ? 0.16 : 0.08}
            />

            <Defs>
              <ClipPath id={clipId}>
                <Rect x={PAD_L} y={yTop} width={PLOT_W} height={Math.max(4, yBot - yTop)} />
              </ClipPath>
            </Defs>
            <G clipPath={`url(#${clipId})`}>
              <Path d={springPath} fill="none" stroke={TIDE_COLOR} strokeWidth={2.75} />
              <Path
                d={neapPath}
                fill="none"
                stroke={TIDE_COLOR}
                strokeWidth={2.25}
                strokeDasharray="4 3"
              />
            </G>

            <Line
              x1={PAD_L}
              x2={WIDTH - PAD_R}
              y1={yTop}
              y2={yTop}
              stroke={TIDE_COLOR}
              strokeWidth={1.75}
            />
            <Line
              x1={PAD_L}
              x2={WIDTH - PAD_R}
              y1={yBot}
              y2={yBot}
              stroke={TIDE_COLOR}
              strokeWidth={1.75}
            />
          </Svg>

          {boxWidth > 0 ? (
            <View
              pointerEvents="none"
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0 }}
            >
              {ticks.map((meters, idx) => (
                <View
                  // oxlint-disable-next-line react/no-array-index-key
                  key={idx}
                  style={{
                    position: "absolute",
                    left: 4,
                    width: Math.max(28, boxWidth * leftFrac - 8),
                    top: heightY(meters, minH, maxH) * scaleY - 7,
                    alignItems: "flex-end",
                  }}
                >
                  <Text size="xxs" tone="muted" numeric dense maxFontSizeMultiplier={1.1}>
                    {fmtTick(meters)}
                  </Text>
                </View>
              ))}

              {/* Upper value pill */}
              <View
                style={{
                  position: "absolute",
                  right: 10,
                  top: topPillTop,
                  paddingHorizontal: 7,
                  paddingVertical: 2,
                  borderRadius: radius.xs,
                  backgroundColor: TIDE_COLOR,
                }}
              >
                <Text
                  size="xxs"
                  weight="medium"
                  numeric
                  dense
                  maxFontSizeMultiplier={1.1}
                  style={{ color: "#ffffff" }}
                >
                  {fmtPill(shownMax)}
                </Text>
              </View>

              {/* Lower value pill */}
              <View
                style={{
                  position: "absolute",
                  right: 10,
                  top: botPillTop,
                  paddingHorizontal: 7,
                  paddingVertical: 2,
                  borderRadius: radius.xs,
                  backgroundColor: TIDE_COLOR,
                }}
              >
                <Text
                  size="xxs"
                  weight="medium"
                  numeric
                  dense
                  maxFontSizeMultiplier={1.1}
                  style={{ color: "#ffffff" }}
                >
                  {fmtPill(shownMin)}
                </Text>
              </View>

              {/* Micro legend */}
              <View
                style={{
                  position: "absolute",
                  left: boxWidth * leftFrac + 4,
                  bottom: 3,
                }}
              >
                <Text size="xxs" tone="muted" dense maxFontSizeMultiplier={1.1}>
                  {`— ${m.alert_tide_spring()}   --- ${m.alert_tide_neap()}`}
                </Text>
              </View>
            </View>
          ) : null}
        </View>
      </GestureDetector>
    </View>
  );
}
