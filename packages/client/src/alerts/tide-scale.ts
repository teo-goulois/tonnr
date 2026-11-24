// The local scale of the tide at a spot, derived from its predicted high and low waters over a
// spring–neap cycle: what water heights and tidal ranges (marnage) the place actually reaches,
// and the spring and neap reference curves the alert editor draws on the web and on phones.
// Decision 031, "The tide".

export type TideExtremeSample = {
  time: Date;
  type: "high" | "low";
  heightMeters: number;
  coefficient?: number | null;
};

export type TideScale = {
  /** Lowest water height offered on the curve, in metres above datum. */
  minHeight: number;
  /** Highest water height offered on the curve, in metres above datum. */
  maxHeight: number;
  /** Midpoint water height of the spot, in metres above datum. */
  meanHeight: number;
  /** Smallest tidal range (marnage) offered on the slider, in metres. */
  minRange: number;
  /** Largest tidal range (marnage) offered on the slider, in metres. */
  maxRange: number;
  /** Reference neap-tide range drawn as the dashed curve, in metres. */
  neapRange: number;
  /** Reference spring-tide range drawn as the solid curve, in metres. */
  springRange: number;
  /** Natural step in metres (0.1 m on most coasts, 0.5 m where the tide spans over 8 m). */
  step: number;
  /** True when the spot's coast prints French/Spanish tide coefficients. */
  hasCoefficients: boolean;
  /** Approximate coefficient for a given tidal range in metres, or null where none are printed. */
  coefAt: (rangeMeters: number) => number | null;
};

/** Fallback scale before a spot's extremes have loaded, or where no station is near. */
export const DEFAULT_TIDE_SCALE: TideScale = {
  minHeight: 0,
  maxHeight: 5,
  meanHeight: 2.5,
  minRange: 0.5,
  maxRange: 5,
  neapRange: 1.5,
  springRange: 4.2,
  step: 0.1,
  hasCoefficients: false,
  coefAt: () => null,
};

const round2 = (value: number) => Math.round(value * 100) / 100;
const floorStep = (value: number, step: number) => round2(Math.floor(value / step + 1e-9) * step);
const ceilStep = (value: number, step: number) => round2(Math.ceil(value / step - 1e-9) * step);

// Fits a simple linear relation between tidal range (m) and Brest coefficient (20–120) from the
// spot's observed high/low turns so the marnage slider can show an approximate coefficient hint
// on French and Spanish Atlantic/Channel coasts.
function coefficientEstimator(pairs: readonly { range: number; coefficient: number }[]) {
  if (pairs.length === 0) return () => null;
  const meanR = pairs.reduce((sum, one) => sum + one.range, 0) / pairs.length;
  const meanC = pairs.reduce((sum, one) => sum + one.coefficient, 0) / pairs.length;
  let num = 0;
  let den = 0;
  for (const one of pairs) {
    num += (one.range - meanR) * (one.coefficient - meanC);
    den += (one.range - meanR) ** 2;
  }
  const slope = den > 0.05 ? num / den : meanR > 0 ? meanC / meanR : 0;
  const intercept = den > 0.05 ? meanC - slope * meanR : 0;
  return (rangeMeters: number) =>
    Math.max(20, Math.min(120, Math.round(intercept + slope * rangeMeters)));
}

/**
 * Derives the local water-height and tidal-range scale of a spot from its predicted extremes
 * (ideally ~16 days covering a spring–neap cycle). Falls back to `DEFAULT_TIDE_SCALE` when fewer
 * than two turns are available.
 */
export function tideScaleFrom(extremes: readonly TideExtremeSample[]): TideScale {
  if (extremes.length < 2) return DEFAULT_TIDE_SCALE;

  const heights = extremes.map((one) => one.heightMeters);
  const rawMinH = Math.min(...heights);
  const rawMaxH = Math.max(...heights);
  const rawSpanH = rawMaxH - rawMinH;
  if (rawSpanH <= 0.05) return DEFAULT_TIDE_SCALE;

  const ranges: number[] = [];
  const coefPairs: { range: number; coefficient: number }[] = [];
  for (let i = 1; i < extremes.length; i++) {
    const prev = extremes[i - 1]!;
    const curr = extremes[i]!;
    if (prev.type === curr.type) continue;
    const range = Math.abs(curr.heightMeters - prev.heightMeters);
    if (range <= 0) continue;
    ranges.push(range);
    const high = curr.type === "high" ? curr : prev;
    if (high.coefficient != null) coefPairs.push({ range, coefficient: high.coefficient });
  }
  if (ranges.length === 0) return DEFAULT_TIDE_SCALE;

  const step = rawSpanH > 8 ? 0.5 : 0.1;
  const padH = Math.max(step, rawSpanH * 0.05);
  const minHeight = Math.max(-5, floorStep(rawMinH - padH, step));
  const maxHeight = Math.min(20, ceilStep(rawMaxH + padH, step));
  const meanHeight = round2((rawMinH + rawMaxH) / 2);

  const rawMinR = Math.min(...ranges);
  const rawMaxR = Math.max(...ranges);
  const spreadR = rawMaxR - rawMinR;
  const padR = Math.max(step * 2, spreadR * 0.1);
  const minRange = Math.max(0, floorStep(rawMinR - padR, step));
  const maxRange = Math.min(25, Math.max(minRange + step * 4, ceilStep(rawMaxR + padR, step)));

  return {
    minHeight,
    maxHeight,
    meanHeight,
    minRange,
    maxRange,
    neapRange: round2(Math.max(minRange, rawMinR)),
    springRange: round2(Math.min(maxRange, rawMaxR)),
    step,
    hasCoefficients: coefPairs.length > 0,
    coefAt: coefficientEstimator(coefPairs),
  };
}

/** Shared geometry for the tide curve control on web and native. */
export const TIDE_CURVE_BOX = {
  width: 292,
  height: 148,
  padTop: 14,
  padBottom: 18,
  padLeft: 38,
  padRight: 10,
} as const;

/** Vertical pixel coordinate in `TIDE_CURVE_BOX` for a water height in metres. */
export function heightY(meters: number, minHeight: number, maxHeight: number) {
  const { height, padTop, padBottom } = TIDE_CURVE_BOX;
  const span = Math.max(0.01, maxHeight - minHeight);
  const clamped = Math.max(minHeight, Math.min(maxHeight, meters));
  return padTop + ((maxHeight - clamped) / span) * (height - padTop - padBottom);
}

/** Water height in metres for a vertical pixel coordinate in `TIDE_CURVE_BOX`. */
export function metersFromY(y: number, minHeight: number, maxHeight: number) {
  const { height, padTop, padBottom } = TIDE_CURVE_BOX;
  const pct = Math.max(0, Math.min(1, (y - padTop) / (height - padTop - padBottom)));
  return maxHeight - pct * (maxHeight - minHeight);
}

/** SVG path of one tidal cycle (low → high → low) for a given tidal range in metres. */
export function tideScaleCurvePath(
  bounds: { minHeight: number; maxHeight: number; meanHeight: number },
  rangeMeters: number,
) {
  const { width, padLeft, padRight } = TIDE_CURVE_BOX;
  const steps = 48;
  const plotW = width - padLeft - padRight;
  const points = Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const x = padLeft + t * plotW;
    const meters = bounds.meanHeight - (rangeMeters / 2) * Math.cos(2 * Math.PI * t);
    const y = heightY(meters, bounds.minHeight, bounds.maxHeight);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  return `M${points.join("L")}`;
}
