import { type Range } from "@repo/client/alerts/alert-words";
import {
  TIDE_CURVE_BOX,
  type TideScale,
  heightY,
  metersFromY,
  tideScaleCurvePath,
} from "@repo/client/alerts/tide-scale";
import { type KeyboardEvent, type PointerEvent, useId, useMemo, useRef } from "react";

import { formatNumber } from "@/lib/format";
import { TIDE_COLOR } from "@/lib/sea-scales";
import { heightIn, heightUnit, metersFrom, useUnits } from "@/lib/units";
import { m } from "@/paraglide/messages.js";

import { rangeWords } from "./alert-words";

const { width: WIDTH, height: HEIGHT, padLeft: PAD_L, padRight: PAD_R } = TIDE_CURVE_BOX;
const PLOT_W = WIDTH - PAD_L - PAD_R;

const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * Interactive water-height band over the spot's local spring and neap tide curves. Dragging the
 * top or bottom edge sets `max` or `min`; dragging the band shifts both together. Reaching the
 * top or bottom edge leaves that side open. Decision 031, "The tide".
 */
export function TideCurveControl({
  scale,
  value,
  onChange,
}: {
  scale: TideScale;
  value: Range | undefined;
  onChange: (next: Range | undefined, moving: boolean) => void;
}) {
  const units = useUnits();
  const clipId = useId();
  const svgRef = useRef<SVGSVGElement>(null);

  // Expand display bounds if an existing alert holds a value outside the local astronomical range.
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

  const emit = (nextMin: number, nextMax: number, moving: boolean) => {
    const eps = stepM * 0.4;
    const min = nextMin <= minH + eps ? undefined : round2(nextMin);
    const max = nextMax >= maxH - eps ? undefined : round2(nextMax);
    if (min === undefined && max === undefined) onChange(undefined, moving);
    else
      onChange(
        { ...(min === undefined ? {} : { min }), ...(max === undefined ? {} : { max }) },
        moving,
      );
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
  const tooClose = yBot - yTop < 22;
  const topPillY = Math.max(2, tooClose ? yTop - 16 : yTop - 9);
  const botPillY = Math.min(HEIGHT - 19, tooClose ? yBot + 1 : yBot - 8);

  const dragRef = useRef<{
    which: "top" | "bot" | "band";
    startY: number;
    startMin: number;
    startMax: number;
  } | null>(null);

  const yInSvg = (clientY: number) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.height <= 0) return 0;
    return ((clientY - rect.top) / rect.height) * HEIGHT;
  };

  const startDrag = (which: "top" | "bot" | "band") => (event: PointerEvent<SVGElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      which,
      startY: yInSvg(event.clientY),
      startMin: shownMin,
      startMax: shownMax,
    };
  };

  const moveDrag = (event: PointerEvent<SVGElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const y = yInSvg(event.clientY);
    if (drag.which === "band") {
      const delta = metersFromY(y, minH, maxH) - metersFromY(drag.startY, minH, maxH);
      const span = drag.startMax - drag.startMin;
      const clampedMin = Math.max(minH, Math.min(maxH - span, snapMeters(drag.startMin + delta)));
      emit(clampedMin, Math.min(maxH, round2(clampedMin + span)), true);
      return;
    }
    const meters = snapMeters(metersFromY(y, minH, maxH));
    if (drag.which === "top") {
      emit(drag.startMin, Math.max(drag.startMin + stepM, meters), true);
    } else {
      emit(Math.min(drag.startMax - stepM, meters), drag.startMax, true);
    }
  };

  const endDrag = (event: PointerEvent<SVGElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    emit(shownMin, shownMax, false);
  };

  const onKey = (which: "top" | "bot") => (event: KeyboardEvent<SVGGElement>) => {
    const delta =
      event.key === "ArrowUp" || event.key === "ArrowRight"
        ? stepM
        : event.key === "ArrowDown" || event.key === "ArrowLeft"
          ? -stepM
          : 0;
    if (delta === 0) return;
    event.preventDefault();
    if (which === "top") {
      emit(
        shownMin,
        Math.max(shownMin + stepM, Math.min(maxH, snapMeters(shownMax + delta))),
        false,
      );
    } else {
      emit(
        Math.min(shownMax - stepM, Math.max(minH, snapMeters(shownMin + delta))),
        shownMax,
        false,
      );
    }
  };

  const fmtTick = (meters: number) => `${formatNumber(heightIn(meters), 1)}${heightUnit()}`;
  const fmtPill = (meters: number) => `${formatNumber(heightIn(meters), 1)} ${heightUnit()}`;
  const ticks = [maxH, (minH + maxH) / 2, minH];

  return (
    <div className="grid gap-xxs">
      <div className="flex items-baseline justify-between gap-xs text-xs">
        <span className="text-neutral-7">{m.alert_tide_water_height()}</span>
        <span className="font-medium text-neutral-10 tabular-nums">
          {isSet && value ? rangeWords("tideHeightMeters", value) : m.alert_tide_water_any()}
        </span>
      </div>
      <div className="edge overflow-hidden rounded-(--radius-xs) bg-neutral-2">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          className="block h-[148px] w-full touch-none select-none"
          role="group"
          aria-label={m.alert_tide_water_height()}
        >
          {ticks.map((meters, idx) => {
            const y = heightY(meters, minH, maxH);
            return (
              // Three ticks: max, mid, min.
              // oxlint-disable-next-line react/no-array-index-key
              <g key={idx}>
                <line
                  x1={PAD_L}
                  x2={WIDTH - PAD_R}
                  y1={y}
                  y2={y}
                  stroke="var(--neutral-4)"
                  strokeDasharray="2 3"
                />
                <text
                  x={PAD_L - 5}
                  y={y + 3}
                  textAnchor="end"
                  className="fill-neutral-7 text-[10px] tabular-nums"
                >
                  {fmtTick(meters)}
                </text>
              </g>
            );
          })}

          {/* Reference spring (solid) and neap (dashed) curves */}
          <path
            d={springPath}
            fill="none"
            stroke="var(--neutral-6)"
            strokeOpacity={0.5}
            strokeWidth={1.75}
          />
          <path
            d={neapPath}
            fill="none"
            stroke="var(--neutral-6)"
            strokeOpacity={0.5}
            strokeWidth={1.5}
            strokeDasharray="4 3"
          />

          {/* Selected water-height band */}
          <rect
            x={PAD_L}
            y={yTop}
            width={PLOT_W}
            height={Math.max(4, yBot - yTop)}
            fill={TIDE_COLOR}
            fillOpacity={isSet ? 0.16 : 0.08}
            className="cursor-grab active:cursor-grabbing"
            onPointerDown={startDrag("band")}
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          />
          <defs>
            <clipPath id={clipId}>
              <rect x={PAD_L} y={yTop} width={PLOT_W} height={Math.max(4, yBot - yTop)} />
            </clipPath>
          </defs>
          <g clipPath={`url(#${clipId})`} pointerEvents="none">
            <path d={springPath} fill="none" stroke={TIDE_COLOR} strokeWidth={2.75} />
            <path
              d={neapPath}
              fill="none"
              stroke={TIDE_COLOR}
              strokeWidth={2.25}
              strokeDasharray="4 3"
            />
          </g>

          {/* Upper handle (max height) */}
          <line
            x1={PAD_L}
            x2={WIDTH - PAD_R}
            y1={yTop}
            y2={yTop}
            stroke={TIDE_COLOR}
            strokeWidth={1.75}
            pointerEvents="none"
          />
          <g
            role="slider"
            tabIndex={0}
            aria-label={m.alert_slider_most({ label: m.alert_tide_water_height() })}
            aria-valuemin={Math.round(heightIn(minH) * 10) / 10}
            aria-valuemax={Math.round(heightIn(maxH) * 10) / 10}
            aria-valuenow={Math.round(heightIn(shownMax) * 10) / 10}
            aria-valuetext={fmtPill(shownMax)}
            className="focus-ring cursor-ns-resize outline-none"
            onPointerDown={startDrag("top")}
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onKeyDown={onKey("top")}
          >
            <rect x={PAD_L} y={yTop - 11} width={PLOT_W} height={20} fill="transparent" />
            <rect
              x={WIDTH - PAD_R - 48}
              y={topPillY}
              width={46}
              height={17}
              rx={8.5}
              fill={TIDE_COLOR}
            />
            <text
              x={WIDTH - PAD_R - 25}
              y={topPillY + 12}
              textAnchor="middle"
              className="fill-white text-[10px] font-semibold tabular-nums"
            >
              {fmtPill(shownMax)}
            </text>
          </g>

          {/* Lower handle (min height) */}
          <line
            x1={PAD_L}
            x2={WIDTH - PAD_R}
            y1={yBot}
            y2={yBot}
            stroke={TIDE_COLOR}
            strokeWidth={1.75}
            pointerEvents="none"
          />
          <g
            role="slider"
            tabIndex={0}
            aria-label={m.alert_slider_least({ label: m.alert_tide_water_height() })}
            aria-valuemin={Math.round(heightIn(minH) * 10) / 10}
            aria-valuemax={Math.round(heightIn(maxH) * 10) / 10}
            aria-valuenow={Math.round(heightIn(shownMin) * 10) / 10}
            aria-valuetext={fmtPill(shownMin)}
            className="focus-ring cursor-ns-resize outline-none"
            onPointerDown={startDrag("bot")}
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onKeyDown={onKey("bot")}
          >
            <rect x={PAD_L} y={yBot - 9} width={PLOT_W} height={20} fill="transparent" />
            <rect
              x={WIDTH - PAD_R - 48}
              y={botPillY}
              width={46}
              height={17}
              rx={8.5}
              fill={TIDE_COLOR}
            />
            <text
              x={WIDTH - PAD_R - 25}
              y={botPillY + 12}
              textAnchor="middle"
              className="fill-white text-[10px] font-semibold tabular-nums"
            >
              {fmtPill(shownMin)}
            </text>
          </g>

          <text x={PAD_L + 4} y={HEIGHT - 5} className="fill-neutral-7 text-[9.5px]">
            {`— ${m.alert_tide_spring()}   --- ${m.alert_tide_neap()}`}
          </text>
        </svg>
      </div>
    </div>
  );
}
