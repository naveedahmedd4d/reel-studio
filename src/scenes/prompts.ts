import type { VideoFormat } from "../schemas";

/**
 * The text to give an image tool for a scene's opening picture. It uses the writer's own picture prompt, or builds one from the
 * scene's action and character, then makes sure the shape is stated and that no words or logos get drawn into the picture.
 */
export function sceneImagePrompt(clip: { imagePrompt?: string }, line: { character: string; motion?: string }, format?: VideoFormat): string {
  const motion = line.motion?.trim() ?? "";
  const fallback = line.character === "narrator"
    ? `A still frame from a 3D Pixar-style cartoon. ${motion}`
    : `A still frame from a 3D Pixar-style cartoon. ${motion} Characters: ${line.character}.`;
  let p = clip.imagePrompt?.trim() || fallback;
  if (!/no text/i.test(p)) p += " No text, no subtitles, no logos.";
  if (format === "16:9") {
    p = p.replace(/vertical\s*9:16/gi, "horizontal 16:9").replace(/\b9:16\b/g, "16:9");
    if (!/16:9/.test(p)) p += " Horizontal 16:9.";
  } else if (!/9:16/.test(p)) p += " Vertical 9:16.";
  return p.replace(/\s+/g, " ").trim();
}
