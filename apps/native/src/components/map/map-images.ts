import type { ImageEntry } from "@maplibre/maplibre-react-native";
import { SEA_ARROW } from "@repo/client/map/sea";
import { ArrowSymbolUpIcon, PinIcon, VideoCameraIcon, WaveIcon } from "@repo/ui/icon";
import { AlphaType, ColorType, Skia } from "@shopify/react-native-skia";

import type { GlyphIcon } from "@/components/shared/glyph";
import { painted } from "@/components/shared/painted-icon";

import { DISC_ICON, IMAGES, WEBCAM_BADGE } from "./features";
import { levelsOf } from "./sea-arrows";
import { type IconInk, iconSvg } from "./svg-string";

// The pictures the map draws in its discs and on its sea, which MapLibre takes as images: the
// web's icons painted with Skia at the phone's density, as the web paints them on a canvas. A
// picture that cannot be painted is left out, and its disc is drawn without it. The painting
// itself is `painted-icon.ts`'s, which the bar of tabs paints its art with too.

function icon(
  glyph: GlyphIcon,
  size: number,
  inks: IconInk[],
  props?: Record<string, unknown>,
): ImageEntry | null {
  try {
    return painted(iconSvg(glyph, { size, inks, ...(props && { props }) }), size);
  } catch {
    return null;
  }
}

function webcamBadge(ink: string, surface: string, diameter: number): ImageEntry | null {
  try {
    const inner = Math.round(diameter * 0.56);
    const pad = (diameter - inner) / 2;
    const glyphSvg = iconSvg(VideoCameraIcon, { size: inner, inks: [{ color: ink }] });
    const innerBody = glyphSvg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "");
    const viewBox = /viewBox="([^"]+)"/.exec(glyphSvg)?.[1] ?? "0 0 20 20";
    const [, , vbW = "20", vbH = "20"] = viewBox.split(/\s+/);
    const scaleX = inner / Number(vbW);
    const scaleY = inner / Number(vbH);
    const half = diameter / 2;
    const ring = 1.5;
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${diameter}" height="${diameter}" viewBox="0 0 ${diameter} ${diameter}">` +
      `<circle cx="${half}" cy="${half}" r="${half - ring / 2}" fill="${surface}" stroke="${ink}" stroke-width="${ring}"/>` +
      `<g transform="translate(${pad} ${pad}) scale(${scaleX} ${scaleY})">${innerBody}</g>` +
      `</svg>`;
    return painted(svg, diameter);
  } catch {
    return null;
  }
}

/**
 * The images of the map, in the theme in force: the wave of a break's disc and the pin of a
 * spot's, in the surface's color, which reads on the ink of their discs, plus the webcam badge.
 */
export function mapImages(surface: string, ink: string): Record<string, ImageEntry> {
  const entries: [string, ImageEntry | null][] = [
    [IMAGES.wave, icon(WaveIcon, DISC_ICON, [{ color: surface }], { strokeWidth: 2 })],
    [IMAGES.pin, icon(PinIcon, DISC_ICON, [{ color: surface }], { strokeWidth: 2 })],
    [IMAGES.webcam, webcamBadge(ink, surface, WEBCAM_BADGE)],
    [
      IMAGES.seaArrow,
      icon(
        ArrowSymbolUpIcon,
        SEA_ARROW.size,
        [
          // The edge is a wider line under the ink, a point on each side, as the web draws it: the
          // icon's box is 18 of its units wide, drawn over the arrow's size in points.
          { color: SEA_ARROW.edge, widen: (2 * 18) / SEA_ARROW.size },
          { color: SEA_ARROW.ink },
        ],
        { strokeWidth: 1.5 },
      ),
    ],
  ];
  return Object.fromEntries(
    entries.filter((entry): entry is [string, ImageEntry] => entry[1] !== null),
  );
}

/** Reads a tile of the sea's direction into its gray levels, with Skia: `seaArrowsReader`'s reader. */
export async function readSeaTile(address: string): Promise<Int16Array | null> {
  const response = await fetch(address);
  if (!response.ok) throw new Error(`The direction tile answered ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const image = Skia.Image.MakeImageFromEncoded(Skia.Data.fromBytes(bytes));
  if (!image) return null;
  const width = image.width();
  const height = image.height();
  const pixels = image.readPixels(0, 0, {
    width,
    height,
    colorType: ColorType.RGBA_8888,
    alphaType: AlphaType.Unpremul,
  });
  if (!pixels || width !== height) return null;
  return levelsOf(pixels);
}
