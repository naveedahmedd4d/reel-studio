import type { VideoFormat } from "./schemas";

type Quality = "final" | "preview";

const SIZES: Record<VideoFormat, Record<Quality, [number, number]>> = {
  "9:16": { final: [1080, 1920], preview: [540, 960] },
  "16:9": { final: [1920, 1080], preview: [960, 540] },
};

/** Pixel size of the output video. A reel with no format is 9:16, as every reel was before formats existed. */
export const outputSize = (format: VideoFormat | undefined, quality: Quality): [number, number] => SIZES[format ?? "9:16"][quality];

/** Width divided by height. */
export const aspectOf = (format: VideoFormat | undefined): number => (format === "16:9" ? 16 / 9 : 9 / 16);

const ASPECT_LABEL = /aspect|ratio|orientation/i;

/** The site settings to show, with the aspect-ratio line set to this reel's format (the rest unchanged). Returns a new list. */
export function settingsForFormat<T extends { label: string; value: string }>(settings: readonly T[], format: VideoFormat | undefined): T[] {
  return settings.map((s) => (ASPECT_LABEL.test(s.label) ? { ...s, value: format ?? "9:16" } : { ...s }));
}
