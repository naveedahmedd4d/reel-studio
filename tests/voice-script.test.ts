import { describe, expect, it } from "vitest";
import { MAX_TRANSCRIPT_CHARS, buildBrief, buildVoiceScriptPrompt, clipTranscript, reelBeats, renderScriptText, voiceKeys, voiceScriptSchema } from "../src/voice/script";
import { isServable } from "../src/lib/security";
import { parseJob } from "../src/jobs/logic";
import { buildScriptPrompt } from "../src/script/prompt";

const script = { title: "Sabr", language: "ur" as const, summary: "About patience.", keyPoints: ["Be patient", "Pray"], script: "First.\n\nSecond." };

describe("voiceKeys", () => {
  it("sits next to the saved voice and can be opened from the feed", () => {
    const k = voiceKeys("youtube", "AbC-1");
    expect(k.scriptText).toBe("audio/youtube-AbC-1-script.txt");
    expect(k.transcriptText).toBe("audio/youtube-AbC-1-transcript.txt");
    expect(isServable(k.scriptText)).toBe(true);
    expect(isServable(k.transcriptText)).toBe(true);
  });
  it("keeps the working json files private", () => {
    const k = voiceKeys("youtube", "AbC-1");
    expect(isServable(k.scriptJson)).toBe(false);
    expect(isServable(k.transcriptJson)).toBe(false);
  });
  it("cannot be steered out of the folder by an odd id", () => {
    expect(voiceKeys("youtube", "../../x").scriptText).toBe("audio/youtube-______x-script.txt");
  });
});

describe("clipTranscript", () => {
  it("keeps short text and cuts long text, saying so", () => {
    expect(clipTranscript("abc")).toEqual({ text: "abc", truncated: false });
    const c = clipTranscript("x".repeat(MAX_TRANSCRIPT_CHARS + 5));
    expect(c.truncated).toBe(true);
    expect(c.text).toHaveLength(MAX_TRANSCRIPT_CHARS);
  });
});

describe("voice script model output", () => {
  it("accepts a complete answer and rejects a thin one", () => {
    expect(voiceScriptSchema.parse(script)).toEqual(script);
    expect(() => voiceScriptSchema.parse({ ...script, keyPoints: [] })).toThrow();
    expect(() => voiceScriptSchema.parse({ ...script, language: "fr" })).toThrow();
  });
  it("renders title, summary, points and script", () => {
    const t = renderScriptText(script);
    expect(t).toContain("Sabr");
    expect(t).toContain("1. Be patient");
    expect(t).toContain("SCRIPT\nFirst.");
  });
  it("asks for faithful output and warns when the transcript was cut", () => {
    expect(buildVoiceScriptPrompt("hello", false)).toContain("do not add ideas");
    expect(buildVoiceScriptPrompt("hello", false)).not.toContain("cut off");
    expect(buildVoiceScriptPrompt("hello", true)).toContain("cut off");
  });
});

describe("reel from a talk", () => {
  it("makes ordered speech slots that add up to the length", () => {
    const b = reelBeats("ur");
    expect(b.beats).toHaveLength(6);
    expect(b.beats.at(-1)!.end).toBe(45);
    expect(b.beats.every((x, i) => i === 0 || x.start === b.beats[i - 1]!.end)).toBe(true);
    expect(b.beats[0]!.wordBudget).toBe(referenceBudget());
  });
  it("brief carries the message, not the whole talk", () => {
    const brief = buildBrief({ ...script, script: "SECRET-FULL-TEXT" });
    expect(brief).toContain("About patience.");
    expect(brief).toContain("- Be patient");
    expect(brief).not.toContain("SECRET-FULL-TEXT");
  });
  it("is added to the script writer's prompt when there is one", () => {
    const base = { beats: reelBeats("ur"), characters: ["Ali"], title: "t", language: "ur" as const };
    expect(buildScriptPrompt({ ...base, brief: "BRIEF-TEXT" })).toContain("BRIEF-TEXT");
    expect(buildScriptPrompt(base)).not.toContain("Message to turn");
  });
});

describe("jobs", () => {
  it.each(["voice_script", "voice_reel"])("%s takes a candidate id only", (type) => {
    expect(parseJob(type, { candidateId: 3 }).type).toBe(type);
    expect(() => parseJob(type, { candidateId: "3" })).toThrow();
  });
});

function referenceBudget() {
  return Math.round((45 / 6) * 2.6);
}
