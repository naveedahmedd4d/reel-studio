const TEXT: Record<string, string> = {
  clip_has_speech_under_narration: "the clip has its own speech, which is turned down under the narrator. For a narrated scene, make a clip where no one talks.",
  clip_shorter_than_narration: "the clip is shorter than the narration, so it was slowed down and its last frame held. Make a longer clip or shorten the narrator line.",
  no_speech: "no speech was heard in this clip, so it plays whole.",
  speech_longer_than_slot: "the speech is longer than its place in the original video, so it was sped up as far as allowed.",
  started_late: "the speech starts a little later than in the original video.",
  no_beat: "this clip has no matching moment in the original video, so it was left out.",
  trimmed_to_original_length: "the last clip was cut to keep the video as long as the original.",
};

/** The warnings saved with a timeline, as plain sentences that name the clip and say what to do. */
export function timelineNotes(report: readonly { slot: string; warnings: readonly string[] }[] | undefined): string[] {
  const notes = (report ?? []).flatMap((r) => r.warnings.map((w) => `${r.slot}: ${TEXT[w] ?? w}`));
  return [...new Set(notes)];
}
