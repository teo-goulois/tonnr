import { describe, expect, it } from "vitest";

import {
  DEFAULT_TIDE_SCALE,
  TIDE_CURVE_BOX,
  heightY,
  metersFromY,
  tideScaleCurvePath,
  tideScaleFrom,
} from "./tide-scale";

const extreme = (
  hoursOffset: number,
  type: "high" | "low",
  heightMeters: number,
  coefficient: number | null = null,
) => ({
  time: new Date(Date.UTC(2026, 10, 24, 0) + hoursOffset * 3600_000),
  type,
  heightMeters,
  coefficient,
});

describe("tideScaleFrom", () => {
  it("falls back to DEFAULT_TIDE_SCALE when fewer than two turns are given", () => {
    expect(tideScaleFrom([])).toEqual(DEFAULT_TIDE_SCALE);
    expect(tideScaleFrom([extreme(0, "low", 1)])).toEqual(DEFAULT_TIDE_SCALE);
  });

  it("derives local water height, tidal range and coefficient estimator for a French coast", () => {
    // Biarritz-like spring–neap span
    const extremes = [
      extreme(0, "low", 0.4),
      extreme(6, "high", 4.4, 102),
      extreme(12, "low", 0.6),
      extreme(18, "high", 4.1, 92),
      extreme(120, "low", 1.5),
      extreme(126, "high", 3.1, 48),
      extreme(132, "low", 1.6),
      extreme(138, "high", 3.0, 44),
    ];

    const scale = tideScaleFrom(extremes);

    expect(scale.step).toBe(0.1);
    expect(scale.minHeight).toBeLessThanOrEqual(0.4);
    expect(scale.maxHeight).toBeGreaterThanOrEqual(4.4);
    expect(scale.minRange).toBeLessThanOrEqual(1.4);
    expect(scale.maxRange).toBeGreaterThanOrEqual(4.0);
    expect(scale.neapRange).toBeCloseTo(1.4, 1);
    expect(scale.springRange).toBeCloseTo(4.0, 1);
    expect(scale.hasCoefficients).toBe(true);
    expect(scale.coefAt(1.5)).toBeGreaterThanOrEqual(40);
    expect(scale.coefAt(1.5)).toBeLessThanOrEqual(55);
    expect(scale.coefAt(4.0)).toBeGreaterThanOrEqual(95);
    expect(scale.coefAt(4.0)).toBeLessThanOrEqual(110);
  });

  it("uses 0.5 m steps on macro-tidal coasts like Saint-Malo", () => {
    const extremes = [
      extreme(0, "low", 0.8),
      extreme(6, "high", 12.6, 108),
      extreme(120, "low", 4.2),
      extreme(126, "high", 8.8, 46),
    ];

    const scale = tideScaleFrom(extremes);

    expect(scale.step).toBe(0.5);
    expect(scale.minHeight).toBeLessThanOrEqual(0.8);
    expect(scale.maxHeight).toBeGreaterThanOrEqual(12.6);
    expect(scale.springRange).toBeCloseTo(11.8, 1);
    expect(scale.neapRange).toBeCloseTo(4.6, 1);
  });

  it("sets hasCoefficients to false where tables print no coefficient", () => {
    const extremes = [
      extreme(0, "low", 0.5, null),
      extreme(6, "high", 3.6, null),
      extreme(120, "low", 1.3, null),
      extreme(126, "high", 2.6, null),
    ];

    const scale = tideScaleFrom(extremes);

    expect(scale.hasCoefficients).toBe(false);
    expect(scale.coefAt(2.5)).toBeNull();
  });

  it("maps heights to SVG y coordinates and back cleanly", () => {
    const yMid = heightY(2.5, 0, 5);
    expect(metersFromY(yMid, 0, 5)).toBeCloseTo(2.5, 2);
    expect(heightY(5, 0, 5)).toBe(TIDE_CURVE_BOX.padTop);
    expect(heightY(0, 0, 5)).toBe(TIDE_CURVE_BOX.height - TIDE_CURVE_BOX.padBottom);

    const path = tideScaleCurvePath({ minHeight: 0, maxHeight: 5, meanHeight: 2.5 }, 3.5);
    expect(path.startsWith("M")).toBe(true);
    expect(path.split("L")).toHaveLength(49);
  });
});
