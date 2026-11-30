import { z } from "zod";

/** Reel language. Per-line language is always `ur` or `en`. */
export const language = z.enum(["ur", "en", "mixed"]);
export const lineLanguage = z.enum(["ur", "en"]);
export const seconds = z.number().finite().min(0);

/** A path relative to DATA_DIR. Never absolute, never contains `..`. */
export const relativeKey = z
  .string()
  .min(1)
  .refine((k) => !k.startsWith("/") && !/^[A-Za-z]:[\\/]/.test(k), "must be relative")
  .refine((k) => !k.split(/[\\/]/).includes(".."), "must not contain '..'");

export const audioSource = z.enum(["clip_voice", "tts", "original"]);

/** The picture shape of a reel: tall for phones, wide for YouTube and long stories. */
export const FORMATS = ["9:16", "16:9"] as const;
export const videoFormat = z.enum(FORMATS);
export type VideoFormat = z.infer<typeof videoFormat>;
