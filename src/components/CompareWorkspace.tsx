"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import LargeTitle from "./LargeTitle";
import OfficialFacts from "./OfficialFacts";
import ThumbnailMaker, { type ThumbnailProps } from "./ThumbnailMaker";
import { TONES, DEFAULT_TONE, type Tone } from "@/lib/tones";
import { DELIVERIES, DEFAULT_DELIVERY, type Delivery } from "@/lib/delivery";
import { usePoll } from "@/lib/use-poll";
import { makeThumbnail } from "@/lib/thumbnail-auto";
import type { CompareScript } from "@/lib/compare-script";
import type { CopyResult, SocialCopy } from "@/lib/copy";
import { withHashtagsBeforeDisclaimer } from "@/lib/disclaimer";

export type CompareItem = { n: number; id: string; name: string; score: number | null; thumb: string | null; videos: number; photos: number };

type Props = {
  id: string;
  title: string;
  items: CompareItem[];
  script: CompareScript | null;
  forcedWinner: number | null;
  audioUrl: string | null;
  durationS: number | null;
  videoUrl: string | null;
  downloadUrl: string | null;
  landscapeUrl: string | null;
  landscapeDownloadUrl: string | null;
  renderFormat: "vertical" | "landscape";
  socialCopy: CopyResult | null;
  renderJobId: string | null;
  renderStartedAt: string | null;
  renderProgress: { stage?: string; percent?: number } | null;
  renderError: string | null;
  thumbnail: ThumbnailProps;
};

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const raw = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  } catch {
    // not JSON
  }
  if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : `Server error (HTTP ${res.status}).`);
  return data as T;
}
const send = <T,>(url: string, body: unknown, method = "POST") =>
  call<T>(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const SECTION_LABEL = { hook: "Hook", intro: "Intro", round: "Round", verdict: "Verdict", outro: "Outro" } as const;

export default function CompareWorkspace(p: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [tone, setTone] = useState<Tone>(DEFAULT_TONE);
  const [winner, setWinner] = useState<number>(p.forcedWinner ?? 0);
  const [lines, setLines] = useState<string[]>(p.script?.scenes.map((s) => s.voiceover) ?? []);
  const [voices, setVoices] = useState<{ id: string; name: string }[]>([]);
  const [voiceId, setVoiceId] = useState("");
  const [delivery, setDelivery] = useState<Delivery>(DEFAULT_DELIVERY);
  const [progress, setProgress] = useState(p.renderProgress);
  const [now, setNow] = useState(Date.now());

  useEffect(() => setLines(p.script?.scenes.map((s) => s.voiceover) ?? []), [p.script]);
  useEffect(() => setProgress(p.renderProgress), [p.renderProgress]);
  useEffect(() => {
    call<{ voices: { id: string; name: string }[]; selected: string }>("/api/voices")
      .then((r) => {
        setVoices(r.voices);
        setVoiceId(r.selected);
      })
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (!p.renderJobId) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [p.renderJobId]);
  usePoll(
    async () => {
      if (!p.renderJobId) return;
      const r = await call<{ status: string; progress?: { stage?: string; percent?: number } | null }>(`/api/jobs/${p.renderJobId}`).catch(() => null);
      if (!r) return;
      if (r.status === "running") setProgress(r.progress ?? null);
      else router.refresh();
    },
    2000,
    { enabled: p.renderJobId !== null },
  );

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    setNote(null);
    try {
      await fn();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(null);
    }
  };

  const words = lines.reduce((n, l) => n + (l.trim() ? l.trim().split(/\s+/).length : 0), 0);
  const dirty = p.script ? lines.some((l, i) => l.trim() !== p.script!.scenes[i]?.voiceover) : false;
  const name = (n: number) => p.items[n - 1]?.name ?? `Product ${n}`;
  const noFootage = p.items.filter((i) => i.videos === 0 && i.photos === 0);
  const photosOnly = p.items.filter((i) => i.videos === 0 && i.photos > 0);
  const elapsed = p.renderStartedAt ? Math.max(0, Math.round((now - new Date(p.renderStartedAt).getTime()) / 1000)) : 0;
  const card = "space-y-3 rounded-2xl bg-white p-4";
  const btn = "rounded-xl bg-accent px-4 py-2.5 font-semibold text-white disabled:opacity-40";
  const btn2 = "rounded-xl border px-4 py-2.5 font-medium text-neutral-700 disabled:opacity-40";

  return (
    <div className="space-y-5">
      <LargeTitle title={p.title} subtitle={<Link href="/compare" className="text-accent">← Comparisons</Link>} />

      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {p.items.map((it) => (
          <li key={it.id} className={`relative rounded-2xl bg-white p-2 ${p.script?.verdict.winner === it.n ? "ring-2 ring-green-500" : ""}`}>
            <Link href={`/scans/${it.id}`} className="block space-y-1.5">
              {it.thumb ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={it.thumb} alt="" className="aspect-square w-full rounded-xl object-cover" />
              ) : (
                <div className="aspect-square w-full rounded-xl bg-neutral-100" />
              )}
              <p className="truncate text-sm font-medium">
                <span className="font-bold">{it.n}.</span> {it.name}
              </p>
              <p className="text-[12px] text-neutral-500">
                {it.score ?? "–"}/100 · {it.videos ? `${it.videos} video${it.videos > 1 ? "s" : ""}` : it.photos ? "photos only" : "no footage"}
              </p>
            </Link>
            {p.script?.verdict.winner === it.n && <span className="absolute right-3 top-3 rounded-full bg-green-600 px-2 py-0.5 text-[11px] font-bold text-white">WINNER</span>}
          </li>
        ))}
      </ul>
      {(noFootage.length > 0 || photosOnly.length > 0) && (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">
          {noFootage.length > 0 && <>No photo or video yet: {noFootage.map((i) => i.name).join(", ")}. Their scenes will show the other products. </>}
          {photosOnly.length > 0 && <>Photos only (slow zoom): {photosOnly.map((i) => i.name).join(", ")}. Upload a video on the scan&apos;s Video tab for real footage.</>}
        </p>
      )}

      {/* 1. Script + verdict */}
      <section className={card}>
        <h2 className="text-lg font-semibold">1. Script &amp; verdict</h2>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="text-sm">
            <span className="text-neutral-500">Tone</span>
            <select value={tone} onChange={(e) => setTone(e.target.value as Tone)} className="mt-1 w-full rounded-lg border px-3 py-2">
              {Object.entries(TONES).map(([k, t]) => (
                <option key={k} value={k}>{t.label}</option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="text-neutral-500">Winner</span>
            <select value={winner} onChange={(e) => setWinner(Number(e.target.value))} className="mt-1 w-full rounded-lg border px-3 py-2">
              <option value={0}>Let the AI decide</option>
              {p.items.map((it) => (
                <option key={it.n} value={it.n}>{it.n}. {it.name}</option>
              ))}
            </select>
          </label>
        </div>
        <button
          type="button"
          className={btn}
          disabled={busy !== null}
          onClick={() => run("script", async () => void (await send(`/api/comparisons/${p.id}/script`, { tone, winner: winner || null })))}
        >
          {busy === "script" ? "Writing (up to a minute)…" : p.script ? "Rewrite script" : "Generate script"}
        </button>

        {p.script && (
          <>
            <div className="rounded-xl bg-green-50 p-3 text-sm">
              <p className="font-semibold text-green-900">
                Verdict: {name(p.script.verdict.winner)} {p.forcedWinner ? "(your pick)" : "(AI's pick)"}
              </p>
              <p className="text-green-900">Ranking: {p.script.verdict.ranking.map((n, i) => `${i + 1}. ${name(n)}`).join(" · ")}</p>
              {p.script.verdict.summary && <p className="mt-1 text-green-800">{p.script.verdict.summary}</p>}
            </div>
            <p className={`text-sm ${words < 400 || words > 560 ? "text-amber-700" : "text-neutral-500"}`}>
              {words} words · about {mmss(words / 2.5)} spoken (target 3:00)
            </p>
            <OfficialFacts check={p.script.officialCheck} text={lines.join(" ")} />
            <ol className="space-y-2">
              {p.script.scenes.map((s, i) => (
                <li key={i} className="space-y-1">
                  <p className="text-[12px] font-semibold uppercase tracking-wide text-neutral-500">
                    {SECTION_LABEL[s.section]} · {s.product ? `${s.product}. ${name(s.product)}` : "All products"}
                    {s.edited ? " · edited" : ""}
                  </p>
                  <textarea
                    value={lines[i] ?? ""}
                    onChange={(e) => setLines((l) => l.map((x, k) => (k === i ? e.target.value : x)))}
                    rows={Math.max(2, Math.ceil((lines[i]?.length ?? 0) / 60))}
                    className="w-full rounded-lg border px-3 py-2 text-[15px]"
                  />
                </li>
              ))}
            </ol>
            {dirty && (
              <button
                type="button"
                className={btn2}
                disabled={busy !== null}
                onClick={() => run("save", async () => void (await send(`/api/comparisons/${p.id}`, { lines }, "PATCH")))}
              >
                {busy === "save" ? "Saving…" : "Save edits (clears voice and video)"}
              </button>
            )}
          </>
        )}
      </section>

      {/* 2. Voice */}
      <section className={`${card} ${!p.script ? "opacity-50" : ""}`}>
        <h2 className="text-lg font-semibold">2. Voiceover</h2>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="text-sm">
            <span className="text-neutral-500">Voice</span>
            <select value={voiceId} onChange={(e) => setVoiceId(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2">
              {voices.length === 0 && <option value="">Default voice</option>}
              {voices.map((v) => (
                <option key={v.id} value={v.id}>{v.name}</option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="text-neutral-500">Delivery</span>
            <select value={delivery} onChange={(e) => setDelivery(e.target.value as Delivery)} className="mt-1 w-full rounded-lg border px-3 py-2">
              {Object.entries(DELIVERIES).map(([k, d]) => (
                <option key={k} value={k}>{d.label}</option>
              ))}
            </select>
          </label>
        </div>
        <button
          type="button"
          className={btn}
          disabled={!p.script || dirty || busy !== null}
          onClick={() =>
            run("voice", async () => {
              const r = await send<{ warning: string | null }>(`/api/comparisons/${p.id}/voice`, { voice_id: voiceId || undefined, delivery });
              if (r.warning) setNote(r.warning);
            })
          }
        >
          {busy === "voice" ? "Recording 3 minutes of voice…" : p.audioUrl ? "Record again" : "Generate voiceover"}
        </button>
        {dirty && <p className="text-sm text-amber-700">Save your script edits first.</p>}
        {p.audioUrl && (
          <div className="space-y-1">
            <audio controls src={p.audioUrl} className="w-full" />
            {p.durationS !== null && <p className="text-sm text-neutral-500">{mmss(p.durationS)} long</p>}
          </div>
        )}
      </section>

      {/* 3. Video */}
      <section className={`${card} ${!p.audioUrl ? "opacity-50" : ""}`}>
        <h2 className="text-lg font-semibold">3. Video</h2>
        <p className="text-sm text-neutral-500">
          Vertical 1080×1920 for TikTok, Reels and Shorts, or landscape 1920×1080 for a YouTube video. Both are cut from each product&apos;s own videos (photos when there are none) to match who is being talked about, with captions, a product label on top and the disclaimer at the end.
        </p>
        {p.renderJobId ? (
          <div className="space-y-2">
            <p className="text-sm">
              {p.renderFormat === "landscape" ? "Landscape" : "Vertical"}: {progress?.stage ?? "Starting"} · {mmss(elapsed)}
            </p>
            <div className="h-2 overflow-hidden rounded-full bg-neutral-100">
              <div className="h-full bg-accent transition-all" style={{ width: `${progress?.percent ?? 2}%` }} />
            </div>
            <button
              type="button"
              className={btn2}
              onClick={() => run("cancel", async () => void (await call(`/api/jobs/${p.renderJobId}`, { method: "DELETE" })))}
            >
              Cancel
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            {(["vertical", "landscape"] as const).map((f) => {
              const has = f === "vertical" ? p.videoUrl : p.landscapeUrl;
              return (
                <button
                  key={f}
                  type="button"
                  className={f === "vertical" ? btn : btn2}
                  disabled={!p.audioUrl || busy !== null}
                  onClick={() => run(`render-${f}`, async () => void (await send(`/api/comparisons/${p.id}/render`, { format: f })))}
                >
                  {busy === `render-${f}` ? "Starting…" : `${has ? "Redo" : "Generate"} ${f === "vertical" ? "vertical 9:16" : "YouTube 16:9"}`}
                </button>
              );
            })}
          </div>
        )}
        {p.renderError && !p.renderJobId && <p className="text-sm text-red-600">{p.renderError}</p>}
        {!p.renderJobId && (p.videoUrl || p.landscapeUrl) && (
          <div className="grid gap-4 sm:grid-cols-2">
            {p.videoUrl && (
              <div className="space-y-2">
                <p className="text-sm font-semibold">Vertical · TikTok, Reels, Shorts</p>
                <video controls src={p.videoUrl} className="mx-auto max-h-[60vh] rounded-xl bg-black" />
                {p.downloadUrl && (
                  <a href={p.downloadUrl} className={`${btn2} block text-center`}>
                    Download vertical MP4
                  </a>
                )}
              </div>
            )}
            {p.landscapeUrl && (
              <div className="space-y-2">
                <p className="text-sm font-semibold">Landscape · YouTube</p>
                <video controls src={p.landscapeUrl} className="w-full rounded-xl bg-black" />
                {p.landscapeDownloadUrl && (
                  <a href={p.landscapeDownloadUrl} className={`${btn2} block text-center`}>
                    Download YouTube MP4
                  </a>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 4. Social copy */}
      <section className={`${card} ${!p.script ? "opacity-50" : ""}`}>
        <h2 className="text-lg font-semibold">4. Social copy</h2>
        <p className="text-sm text-neutral-500">
          Titles, descriptions and hashtags for TikTok, Instagram and YouTube. TikTok and Instagram tease the winner; YouTube gets chapters when the voiceover is done, and a thumbnail (one you already saved is kept).
        </p>
        <button
          type="button"
          className={btn}
          disabled={!p.script || busy !== null}
          onClick={() =>
            run("copy", async () => {
              // Both take a few seconds, so side by side. A thumbnail problem never blocks the copy.
              const thumb =
                p.thumbnail.saved || !p.thumbnail.ready
                  ? null
                  : makeThumbnail(`/api/comparisons/${p.id}`, p.items, p.thumbnail.photos, p.script!.verdict.ranking).catch(
                      (e) => `The thumbnail wasn't made: ${e instanceof Error ? e.message : "something went wrong."}`,
                    );
              await send(`/api/comparisons/${p.id}/copy`, {});
              setNote(await thumb);
            })
          }
        >
          {busy === "copy" ? "Writing…" : p.socialCopy ? "Rewrite social copy" : "Generate social copy"}
        </button>
        {p.socialCopy && (
          <div className="space-y-3">
            {(["tiktok", "instagram", "youtube"] as const).map((pl) => (
              <CopyCard key={pl} id={p.id} platform={pl} copy={p.socialCopy![pl]} disabled={busy !== null} hasLandscape={Boolean(p.landscapeUrl)} hasThumbnail={Boolean(p.thumbnail.saved)}>
                {pl === "youtube" && p.script && (
                  <ThumbnailMaker base={`/api/comparisons/${p.id}`} items={p.items} ranking={p.script.verdict.ranking} disabled={busy !== null} {...p.thumbnail} />
                )}
              </CopyCard>
            ))}
          </div>
        )}
      </section>

      {note && <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">{note}</p>}
      {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      <button
        type="button"
        className="text-sm text-red-600"
        disabled={busy !== null}
        onClick={() => {
          if (!confirm("Delete this comparison and its voice and video?")) return;
          void run("delete", async () => {
            await call(`/api/comparisons/${p.id}`, { method: "DELETE" });
            router.push("/compare");
          });
        }}
      >
        Delete comparison
      </button>
    </div>
  );
}

const PLATFORM_LABEL = { tiktok: "TikTok", instagram: "Instagram", youtube: "YouTube" } as const;

function CopyCard({
  id,
  platform,
  copy,
  disabled,
  hasLandscape,
  hasThumbnail,
  children,
}: {
  id: string;
  platform: keyof typeof PLATFORM_LABEL;
  copy: SocialCopy;
  disabled: boolean;
  hasLandscape: boolean;
  hasThumbnail: boolean;
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const [title, setTitle] = useState(copy.title);
  const [description, setDescription] = useState(copy.description);
  const [tags, setTags] = useState(copy.hashtags.join(" "));
  const [state, setState] = useState<string | null>(null);
  useEffect(() => {
    setTitle(copy.title);
    setDescription(copy.description);
    setTags(copy.hashtags.join(" "));
  }, [copy]);

  const hashtags = tags.split(/[\s,]+/).map((t) => t.replace(/^#/, "")).filter(Boolean);
  const dirty = title !== copy.title || description !== copy.description || hashtags.join(" ") !== copy.hashtags.join(" ");
  // YouTube tags go in their own field; the others take hashtags on their own line just above the disclaimer.
  const full =
    platform === "youtube"
      ? `${title}\n\n${description}`
      : `${title}\n\n${withHashtagsBeforeDisclaimer(description, hashtags.map((t) => `#${t}`).join(" "))}`;
  const [ytPrivacy, setYtPrivacy] = useState<"private" | "unlisted" | "public">("private");
  const [posted, setPosted] = useState<string | null>(null);
  const postYouTube = async (again = false) => {
    if (dirty) {
      setState("Save your edits first.");
      return;
    }
    setState("Uploading to YouTube… this can take a few minutes.");
    try {
      const row = await send<{ permalink: string | null; thumbnail: "set" | "none" | "failed"; thumbnail_error?: string }>(`/api/comparisons/${id}/post`, { privacy: ytPrivacy, again });
      setPosted(row.permalink);
      setState(row.thumbnail === "failed" ? `Posted to YouTube, but without the thumbnail. ${row.thumbnail_error ?? ""}` : row.thumbnail === "set" ? "Posted to YouTube with your thumbnail" : "Posted to YouTube");
      router.refresh();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Posting failed.";
      if (/Post again/.test(msg) && confirm(`${msg}\n\nPost it again?`)) return postYouTube(true);
      setState(msg);
    }
  };

  const copyText = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setState(`${what} copied`);
    } catch {
      setState("Couldn't copy. Select the text instead.");
    }
    setTimeout(() => setState(null), 2000);
  };
  const save = async () => {
    setState("Saving…");
    try {
      await send(`/api/comparisons/${id}/copy`, { platform, title, description, hashtags }, "PATCH");
      setState("Saved");
      router.refresh();
    } catch (e) {
      setState(e instanceof Error ? e.message : "Saving failed.");
    }
  };

  return (
    <div className="space-y-2 rounded-xl border p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold">{PLATFORM_LABEL[platform]}</p>
        <div className="flex gap-2 text-sm">
          <button type="button" className="rounded-lg border px-3 py-1.5" onClick={() => copyText(full, platform === "youtube" ? "Title + description" : "Caption")}>
            Copy all
          </button>
          {platform === "youtube" && (
            <button type="button" className="rounded-lg border px-3 py-1.5" onClick={() => copyText(hashtags.join(", "), "Tags")}>
              Copy tags
            </button>
          )}
        </div>
      </div>
      <input value={title} onChange={(e) => setTitle(e.target.value)} className="w-full rounded-lg border px-3 py-2 font-medium" aria-label={`${PLATFORM_LABEL[platform]} title`} />
      <textarea
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        rows={platform === "youtube" ? 10 : 6}
        className="w-full rounded-lg border px-3 py-2 text-[15px]"
        aria-label={`${PLATFORM_LABEL[platform]} description`}
      />
      <input value={tags} onChange={(e) => setTags(e.target.value)} className="w-full rounded-lg border px-3 py-2 text-sm text-blue-700" aria-label={`${PLATFORM_LABEL[platform]} hashtags`} />
      <div className="flex items-center gap-3">
        {dirty && (
          <button type="button" className="rounded-lg bg-accent px-3 py-1.5 text-sm font-semibold text-white" disabled={disabled} onClick={save}>
            Save
          </button>
        )}
        {state && <span className="text-sm text-neutral-500">{state}</span>}
      </div>
      {children}
      {platform === "youtube" && (
        <div className="space-y-2 border-t pt-2">
          <p className="text-xs text-neutral-500">
            Posts the landscape (1920×1080) cut as a regular YouTube video, not a Short. Until Google audits the app, YouTube keeps it private.{" "}
            {hasThumbnail ? "Your saved thumbnail goes with it." : "No thumbnail saved yet: YouTube will pick a frame."}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={ytPrivacy}
              onChange={(e) => setYtPrivacy(e.target.value as typeof ytPrivacy)}
              className="rounded-lg border px-2 py-1.5 text-sm"
              aria-label="YouTube visibility"
            >
              <option value="private">Private</option>
              <option value="unlisted">Unlisted</option>
              <option value="public">Public</option>
            </select>
            <button
              type="button"
              className="rounded-lg bg-accent px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
              disabled={disabled || !hasLandscape || state?.startsWith("Uploading")}
              onClick={() => void postYouTube()}
            >
              Post to YouTube
            </button>
            {!hasLandscape && <span className="text-xs text-neutral-500">Render the Landscape video first.</span>}
            {posted && (
              <a href={posted} target="_blank" rel="noreferrer" className="text-sm text-blue-700 underline">
                Open on YouTube
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
