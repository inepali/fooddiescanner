// Tests for the TikTok growth changes (Dec 2026): short hook-first scripts, platform captions,
// the on-screen hook, the short disclaimer, music and loudness, footage cap and posting rules.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { cleanOnScreenHook, cleanSearchPhrase, closingQuestion, parseScript, estimatedSeconds, buildPrompt, MAX_WORDS, MIN_WORDS } from "./script.ts";
import { applyEdits } from "./script-edit.ts";
import { hasBannedOpening } from "./hooks.ts";
import {
  CAPTION_DISCLAIMER_SHORT,
  VIDEO_DISCLAIMER,
  VIDEO_DISCLAIMER_SHORT,
  disclaimerEnd,
  pinnedComment,
  withHashtagsBeforeDisclaimer,
  withPlatformDisclaimer,
} from "./disclaimer.ts";
import { withPublicLink } from "./public-link.ts";
import { OFF_CREDIT, finishScanCopy, focusedHashtags, parseCopy, youtubeShortTitle, buildCopyPrompt } from "./copy.ts";
import { categoryCooldownWarning, isDeadHour, suggestSlots, localDate, tzOffsetMinutes } from "./post-schedule.ts";
import { planFootage } from "./timeline.ts";
import { buildAss } from "./captions.ts";
import { buildFfmpegArgs, runFfmpeg } from "./render.ts";
import { hookText, pickMusic } from "./render-options.ts";
import { maxVideoSeconds, spokenSeconds } from "./video-length.ts";
import { speechBody } from "./elevenlabs.ts";

// ---------- script ----------

test("script: hook fields are parsed and cleaned", () => {
  const s = parseScript(
    JSON.stringify({
      title: "T",
      onScreenHook: "Costco butter: 38/100, not just cream? really now",
      searchPhrase: "#Costco Butter, Ingredients!",
      scenes: [{ seconds: 3, visual: "v", voiceover: "Costco's Kirkland butter. Would you still buy it? Follow for the next scan." }],
    }),
  );
  assert.equal(s.onScreenHook, "Costco butter: not just cream? really"); // the score is the ring's job; 6 words max
  assert.equal(s.searchPhrase, "costco butter ingredients");
  assert.equal(cleanOnScreenHook(42), "");
  assert.equal(cleanSearchPhrase("oreo"), ""); // one word is not a phrase
  assert.equal(closingQuestion(s), "Would you still buy it?");
  assert.equal(estimatedSeconds(s), spokenSeconds(13));
});

test("script: prompt is finding-first, 15-20 s, one main point, no spoken score", () => {
  const ings = Array.from({ length: 10 }, (_, i) => ({ name: `I${i}`, score: 95 - i * 9, reason: null }));
  const p = buildPrompt({ productName: "Kirkland Butter", overall: 38, allergens: [], ingredients: ings });
  assert.match(p, /15-20 second vertical/);
  assert.match(p, new RegExp(`between ${MIN_WORDS} and ${MAX_WORDS} words`));
  assert.match(p, /ONE main finding/);
  assert.match(p, /"onScreenHook"/);
  assert.match(p, /"searchPhrase"/);
  assert.match(p, /MAIN FINDING[^]*I9 \[poor\][^]*THE OTHER SIDE[^]*I0 \[good\]/); // a low scorer leads with the concern
  assert.match(p, /Listed FIRST on the label: I0\./);
  assert.match(p, /never ask for likes/i);
  assert.doesNotMatch(p, /\b38\b/);
  assert.equal(hasBannedOpening("Kirkland butter: every ingredient explained."), true);
  assert.equal(hasBannedOpening("Every ingredient explained."), true);
  assert.equal(hasBannedOpening("Costco's butter isn't just cream."), false);
});

test("script edits keep the hook style, on-screen hook and search phrase, and can change them", () => {
  const prev = { title: "T", hook: "store" as const, onScreenHook: "Old hook", searchPhrase: "old phrase", scenes: [{ seconds: 3, visual: "v", voiceover: "Hi." }] };
  const kept = applyEdits(prev, { scenes: [{ from: 0, voiceover: "Hi." }] });
  assert.equal(kept.hook, "store");
  assert.equal(kept.onScreenHook, "Old hook");
  assert.equal(kept.searchPhrase, "old phrase");
  const changed = applyEdits(prev, { onScreenHook: "New hook here", searchPhrase: "new search phrase", scenes: [{ from: 0, voiceover: "Hi." }] });
  assert.equal(changed.onScreenHook, "New hook here");
  assert.equal(changed.searchPhrase, "new search phrase");
  const cleared = applyEdits(prev, { onScreenHook: "", scenes: [{ from: 0, voiceover: "Hi." }] });
  assert.equal("onScreenHook" in cleared, false);
});

// ---------- captions and disclaimer ----------

test("platform disclaimer: short note on TikTok and Instagram, full text on YouTube", () => {
  const full = `Body\n\n${VIDEO_DISCLAIMER}\n\n${OFF_CREDIT}`;
  const tt = withPlatformDisclaimer(full, "tiktok");
  assert.equal(tt, `Body\n\n${CAPTION_DISCLAIMER_SHORT}\n\n${OFF_CREDIT}`);
  assert.equal(withPlatformDisclaimer(tt, "instagram"), tt); // already short: unchanged
  assert.equal(withPlatformDisclaimer(tt, "youtube"), full); // back to the full one
  assert.equal(withPlatformDisclaimer("Body", "tiktok"), `Body\n\n${CAPTION_DISCLAIMER_SHORT}`);
  assert.equal(withPlatformDisclaimer(`Body\n\n${OFF_CREDIT}`, "tiktok"), `Body\n\n${CAPTION_DISCLAIMER_SHORT}\n\n${OFF_CREDIT}`);
  // the public link and the hashtags still land in the right places
  const linked = withPublicLink(tt, "https://x.app/p/1");
  assert.equal(linked, `Body\n\n${CAPTION_DISCLAIMER_SHORT}\n\nFull ingredient breakdown: https://x.app/p/1\n\n${OFF_CREDIT}`);
  assert.equal(disclaimerEnd(tt), tt.indexOf(CAPTION_DISCLAIMER_SHORT) + CAPTION_DISCLAIMER_SHORT.length);
  assert.equal(withHashtagsBeforeDisclaimer(tt, "#a #b"), `Body\n\n#a #b\n\n${CAPTION_DISCLAIMER_SHORT}\n\n${OFF_CREDIT}`);
  assert.equal(pinnedComment(), VIDEO_DISCLAIMER);
  assert.equal(pinnedComment(OFF_CREDIT), `${VIDEO_DISCLAIMER}\n\n${OFF_CREDIT}`);
});

test("scan copy: short disclaimer, score in the TikTok title, searchable YouTube title, focused hashtags", () => {
  const raw = JSON.stringify({
    tiktok: { title: "Costco Kirkland butter ingredients", description: "Cream is fine; natural flavorings less so.", hashtags: ["costcofinds", "kirkland", "food", "readthelabel", "butter", "fyp", "extra"] },
    instagram: { title: "i", description: "d", hashtags: ["healthyeating", "kirkland", "butter"] },
    youtube: { title: "whatever", description: "yd", hashtags: ["kirkland", "butter", "food"] },
  });
  const parsed = parseCopy(raw, true, "Would you still buy it? Tell me in the comments.", { disclaimer: "short" });
  assert.ok(parsed.tiktok.description.includes(CAPTION_DISCLAIMER_SHORT));
  assert.ok(!parsed.tiktok.description.includes(VIDEO_DISCLAIMER));
  assert.ok(parsed.youtube.description.includes(VIDEO_DISCLAIMER));
  assert.ok(parsed.tiktok.description.startsWith("Cream is fine; natural flavorings less so.\n\nWould you still buy it?"));
  const done = finishScanCopy(parsed, { productName: "KIRKLAND SIGNATURE unsalted butter", overall: 38 });
  assert.equal(done.tiktok.title, "Costco Kirkland butter ingredients: 38/100");
  assert.deepEqual(done.tiktok.hashtags, ["costcofinds", "kirkland", "readthelabel", "butter", "extra"]);
  assert.deepEqual(done.instagram.hashtags, ["kirkland", "butter"]);
  assert.equal(done.youtube.title, "Kirkland Signature Unsalted Butter Ingredients: 38/100");
  assert.equal(youtubeShortTitle("x".repeat(150), 50).length, 100);
  assert.deepEqual(focusedHashtags(["food", "oreo", "nutriscore"]), ["oreo"]);
  const p = buildCopyPrompt({ productName: "Oreo", overall: 33, scriptTitle: null, ingredients: [], searchPhrase: "is oreo healthy", question: "Would you still buy it?" });
  assert.match(p, /is oreo healthy/);
  assert.match(p, /NEVER broad tags/);
  assert.doesNotMatch(p, /Tomorrow:/);
});

// ---------- posting ----------

test("posting: never suggests 11 PM to 7 AM, and warns on a repeated category", () => {
  for (const now of [new Date("2026-12-17T04:00:00Z"), new Date("2026-12-19T23:30:00Z"), new Date("2026-07-01T12:00:00Z")]) {
    for (const p of ["tiktok", "youtube"] as const) {
      for (const s of suggestSlots(p, now, [], { count: 5 })) {
        const t = new Date(s.at).getTime();
        const hour = new Date(t + tzOffsetMinutes(t) * 60000).getUTCHours();
        assert.equal(isDeadHour(hour), false, `${p} ${s.label}`);
        assert.ok(localDate(t).day >= 0);
      }
    }
  }
  const now = new Date("2026-12-17T15:00:00Z");
  assert.equal(categoryCooldownWarning("milk", [], now), null);
  assert.equal(categoryCooldownWarning(null, [now], now), null);
  assert.equal(categoryCooldownWarning("milk", [new Date("2026-12-01T15:00:00Z")], now), null); // 16 days ago
  assert.match(categoryCooldownWarning("milk", [new Date("2026-12-15T15:00:00Z")], now) ?? "", /^Another milk video is posted or booked within 7 days/);
  assert.match(categoryCooldownWarning("milk", [new Date("2026-12-15T15:00:00Z"), new Date("2026-12-19T15:00:00Z")], now) ?? "", /^2 other milk videos are/);
});

// ---------- render ----------

test("footage is cut shortly after the narration when maxOverrun is set", () => {
  const plan = planFootage([20, 20, 20], 30, { maxOverrun: 1.5 });
  assert.equal(plan.total, 31.5);
  assert.deepEqual(plan.parts.map((p) => [p.index, p.duration]), [[0, 20], [1, 11.5]]);
  assert.equal(planFootage([20, 20], 30).total, 40); // without the cap: unchanged behaviour
  const tiny = planFootage([31.2, 10], 30, { maxOverrun: 1.5 });
  assert.deepEqual(tiny.parts.map((p) => [p.index, Math.round(p.duration * 10) / 10]), [[0, 31.5]]); // a 0.3 s sliver is folded in
});

test("captions: hook over the first 3 s, short disclaimer as a small line at the end", () => {
  const ass = buildAss({ words: [], duration: 30, fontName: "X", hook: "Costco butter: not just cream?", disclaimer: VIDEO_DISCLAIMER_SHORT, disclaimerStyle: "line" });
  assert.match(ass, /Style: Hook,/);
  assert.match(ass, /Dialogue: 3,0:00:00\.00,0:00:03\.00,Hook,.*COSTCO BUTTER: NOT JUST CREAM\?/);
  assert.match(ass, /Dialogue: 2,0:00:25\.00,0:00:30\.00,DisclaimerLine,/);
  assert.doesNotMatch(ass, /,Disclaimer,,/);
  assert.ok(ass.includes("Brands belong to their owners"));
  assert.doesNotMatch(buildAss({ words: [], duration: 30, fontName: "X" }), /,Hook,/);
  assert.equal(hookText(undefined, "Kirkland Signature Organic Reduced Fat Milk Half Gallon"), "Kirkland Signature Organic Reduced Fat Milk");
  assert.equal(hookText("Costco milk, read honestly", "x"), "Costco milk, read honestly");
});

test("length guard and voice preset", () => {
  assert.equal(maxVideoSeconds(undefined), 45);
  assert.equal(maxVideoSeconds("50"), 50);
  assert.equal(maxVideoSeconds("nope"), 45);
  const body = speechBody("Hi", "punchy") as { voice_settings: { speed: number } };
  assert.equal(body.voice_settings.speed, 1.1);
});

test("pickMusic: none without files, a stable pick per scan, env overrides", async () => {
  const dir = mkdtempSync(join(tmpdir(), "music-"));
  try {
    assert.equal(await pickMusic("scan-1", join(dir, "missing")), null);
    assert.equal(await pickMusic("scan-1", dir), null);
    writeFileSync(join(dir, "a.mp3"), "");
    writeFileSync(join(dir, "b.mp3"), "");
    writeFileSync(join(dir, "README.md"), "");
    const one = await pickMusic("scan-1", dir);
    assert.ok(one === join(dir, "a.mp3") || one === join(dir, "b.mp3"));
    assert.equal(await pickMusic("scan-1", dir), one);
    process.env.MUSIC_BED = "off";
    assert.equal(await pickMusic("scan-1", dir), null);
  } finally {
    delete process.env.MUSIC_BED;
    rmSync(dir, { recursive: true, force: true });
  }
});

test("ffmpeg args: loudness and a ducked music bed map a mixed audio track", () => {
  const base = { segments: [{ kind: "image" as const, file: "a.jpg", duration: 5 }], audioFile: "v.mp3", assFile: "c.ass", fontsDir: "f", outFile: "o.mp4", total: 6, audioSeconds: 5 };
  const plain = buildFfmpegArgs(base);
  assert.equal(plain[plain.indexOf("-map", plain.indexOf("[vout]")) + 1], "1:a");
  assert.ok(plain.includes("-af")); // padding stays as before when nothing is mixed
  const mixed = buildFfmpegArgs({ ...base, loudness: true, musicFile: "m.mp3" });
  const graph = mixed[mixed.indexOf("-filter_complex") + 1];
  assert.match(graph, /loudnorm=I=-14/);
  assert.match(graph, /apad=whole_dur=6\.000/);
  assert.match(graph, /\[2:a\]aformat=[^;]*volume=-22\.0dB/);
  assert.match(graph, /sidechaincompress/);
  assert.match(graph, /amix=inputs=2:duration=first:normalize=0\[aout\]/);
  assert.equal(mixed[mixed.indexOf("-map", mixed.indexOf("[vout]")) + 1], "[aout]");
  assert.ok(!mixed.includes("-af"));
  assert.equal(mixed[mixed.indexOf("m.mp3") - 3], "-stream_loop");
});

test("real ffmpeg: hook, short disclaimer, loudness and music render a 6 s video", { timeout: 120_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "growth-render-"));
  try {
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=c=gray:s=720x1280", "-frames:v", "1", join(dir, "photo.jpg")]);
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=frequency=300:duration=5", "-ar", "8000", join(dir, "voice.wav")]);
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=frequency=600:duration=2", "-ac", "2", join(dir, "music.mp3")]);
    mkdirSync(join(dir, "fonts"));
    writeFileSync(
      join(dir, "c.ass"),
      buildAss({ words: [{ text: "Hello", start: 0.2, end: 0.8 }], duration: 6, fontName: "DejaVu Sans", hook: "Costco butter, read honestly", disclaimer: VIDEO_DISCLAIMER_SHORT, disclaimerStyle: "line" }),
    );
    const out = join(dir, "out.mp4");
    await runFfmpeg(
      buildFfmpegArgs({
        segments: [{ kind: "image", file: join(dir, "photo.jpg"), duration: 6 }],
        audioFile: join(dir, "voice.wav"),
        assFile: join(dir, "c.ass"),
        fontsDir: join(process.cwd(), "assets/fonts"),
        outFile: out,
        total: 6,
        audioSeconds: 5,
        preset: "ultrafast",
        loudness: true,
        musicFile: join(dir, "music.mp3"),
      }),
      "ffmpeg",
    );
    const probe = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name:format=duration", "-of", "json", out]).toString());
    assert.ok(probe.streams.some((s: { codec_name: string }) => s.codec_name === "aac"));
    assert.ok(Math.abs(Number(probe.format.duration) - 6) < 0.3, `duration ${probe.format.duration}`);
    // the music keeps playing after the voice ends (5-6 s), so the last second is not silent
    const r = spawnSync("ffmpeg", ["-hide_banner", "-ss", "5.2", "-i", out, "-t", "0.6", "-af", "volumedetect", "-f", "null", "-"], { encoding: "utf8" });
    const mean = Number(/mean_volume:\s*(-?[\d.]+) dB/.exec(r.stderr)?.[1]);
    assert.ok(mean > -60 && mean < -10, `music bed level ${mean} dB`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
