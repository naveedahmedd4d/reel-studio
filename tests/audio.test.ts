import path from "node:path";
import { describe, expect, it } from "vitest";
import { audioArgs, audioBase, audioKey, isDownloadableUrl, safeId, savedAudioKey } from "../src/discover/audio";
import { isServable } from "../src/lib/security";
import { parseJob } from "../src/jobs/logic";

describe("file names", () => {
  it("makes the same name for the same video, so saving twice cannot duplicate", () => {
    expect(audioBase("youtube", "AbC-123_x")).toBe("youtube-AbC-123_x");
    expect(audioKey("youtube", "AbC-123_x", "mp3")).toBe("audio/youtube-AbC-123_x.mp3");
    expect(audioKey("tiktok", "7712161998238158093", "m4a")).toBe("audio/tiktok-7712161998238158093.m4a");
  });
  it("cleans anything unsafe out of an id, so it can never leave the audio folder", () => {
    expect(safeId("../../etc/passwd")).toBe("______etc_passwd");
    expect(safeId("a b/c\\d?e")).toBe("a_b_c_d_e");
    expect(safeId("")).toBe("video");
    expect(safeId("x".repeat(200))).toHaveLength(60);
    expect(audioBase("../x", "id")).toBe("x-id");
  });
});

describe("savedAudioKey", () => {
  const has = (...keys: string[]) => (p: string) => keys.some((k) => p === path.join("/data", k));
  it("finds an MP3, or else an M4A, and prefers the MP3", () => {
    expect(savedAudioKey("/data", "youtube", "v1", has("audio/youtube-v1.mp3"))).toBe("audio/youtube-v1.mp3");
    expect(savedAudioKey("/data", "youtube", "v1", has("audio/youtube-v1.m4a"))).toBe("audio/youtube-v1.m4a");
    expect(savedAudioKey("/data", "youtube", "v1", has("audio/youtube-v1.m4a", "audio/youtube-v1.mp3"))).toBe("audio/youtube-v1.mp3");
  });
  it("is null when nothing is saved, and does not mix up videos", () => {
    expect(savedAudioKey("/data", "youtube", "v1", () => false)).toBeNull();
    expect(savedAudioKey("/data", "youtube", "v1", has("audio/youtube-v2.mp3"))).toBeNull();
    expect(savedAudioKey("/data", "tiktok", "v1", has("audio/youtube-v1.mp3"))).toBeNull();
  });
});

describe("audioArgs", () => {
  it("extracts MP3 audio only, never a playlist", () => {
    const a = audioArgs("https://www.youtube.com/watch?v=x", "/data/audio", "youtube-x", "mp3");
    expect(a).toEqual(expect.arrayContaining(["-x", "--audio-format", "mp3", "--no-playlist", "--max-filesize", "500M"]));
    expect(a[a.indexOf("-o") + 1]).toBe(path.join("/data/audio", "youtube-x.%(ext)s"));
    expect(a.at(-1)).toBe("https://www.youtube.com/watch?v=x");
  });
  it("falls back to the original M4A audio, which needs no ffmpeg", () => {
    const a = audioArgs("https://example.com/v", "/d", "b", "m4a");
    expect(a).toEqual(expect.arrayContaining(["-f", "bestaudio[ext=m4a]/bestaudio"]));
    expect(a).not.toContain("-x");
  });
  it("puts the link last, so it can never be read as an option", () => {
    expect(audioArgs("https://x/--exec", "/d", "b", "mp3").at(-1)).toBe("https://x/--exec");
  });
});

describe("isDownloadableUrl", () => {
  it.each(["https://www.youtube.com/watch?v=x", "http://127.0.0.1:8000/a.mp4"])("accepts %s", (u) => expect(isDownloadableUrl(u)).toBe(true));
  it.each(["file:///etc/passwd", "javascript:alert(1)", "ftp://x/y", "not a url", "", null, undefined])("rejects %j", (u) => expect(isDownloadableUrl(u)).toBe(false));
});

describe("serving saved voices", () => {
  it("allows audio files in the audio folder", () => {
    expect(isServable("audio/youtube-AbC123.mp3")).toBe(true);
    expect(isServable("audio/tiktok-77.m4a")).toBe(true);
  });
  it.each(["audio/../.env", "audio/x.mp3/../../.env", "audio/sub/x.mp3", "audio/x.wav", "audio/x.mp3.exe", "audio/.env", "audio/x y.mp3", "audio/x.json"])("refuses %s", (k) => {
    expect(isServable(k)).toBe(false);
  });
});

describe("download_audio job", () => {
  it("takes a candidate id and nothing else", () => {
    expect(parseJob("download_audio", { candidateId: 5 })).toEqual({ type: "download_audio", payload: { candidateId: 5 } });
    expect(() => parseJob("download_audio", { candidateId: "5; rm -rf" })).toThrow();
    expect(() => parseJob("download_audio", {})).toThrow();
  });
});
