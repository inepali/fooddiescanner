"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { readJson } from "@/lib/image";
import { fetchIdeas, photoUrl, saveThumbnail, startDesign, type ThumbPhotos } from "@/lib/thumbnail-auto";
import { drawThumbnail, loadThumbFont, ownPicture, toJpeg } from "@/lib/thumbnail-draw";
import {
  HEADLINE_MAX,
  THUMB_H,
  TALL_H,
  TALL_W,
  THUMB_PALETTES,
  THUMB_SCORES,
  THUMB_W,
  layoutsFor,
  wordKey,
  type ThumbDesign,
  type ThumbIdea,
  type ThumbLayout,
  type ThumbPalette,
  type ThumbPhoto,
  type ThumbScores,
} from "@/lib/thumbnail";

export type ThumbnailProps = {
  /** False until migration 0030 (comparisons) or 0031 (scans) has been run. */
  ready: boolean;
  photos: ThumbPhotos;
  saved: { url: string; downloadUrl: string; design: unknown } | null;
  posted: boolean;
};
type Props = ThumbnailProps & {
  /** The owner's API address: /api/comparisons/<id> or /api/scans/<id>. */
  base: string;
  /** Vertical, for a Short of one product. */
  tall?: boolean;
  items: { n: number; name: string; score: number | null }[]; ranking: number[]; disabled: boolean };

const chip = (on: boolean) => `rounded-lg border px-3 py-1.5 text-sm ${on ? "border-accent bg-accent-soft font-semibold text-accent" : "text-neutral-700"}`;

/** YouTube thumbnail for a landscape comparison or a vertical Short: AI ideas, your photos, live preview; or your own picture. */
export default function ThumbnailMaker({ base, tall = false, items, ranking, disabled, ready, photos, saved, posted }: Props) {
  const router = useRouter();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const images = useRef(new Map<string, HTMLImageElement>());
  const [loaded, setLoaded] = useState(0); // bumps when a photo or the font arrives, to redraw
  const [design, setDesign] = useState<ThumbDesign>(() => startDesign(saved?.design, photos, ranking, tall));
  const [savedDesign, setSavedDesign] = useState<string | null>(saved?.design ? JSON.stringify(design) : null);
  const untouched = useRef(JSON.stringify(design));
  const [ideas, setIdeas] = useState<ThumbIdea[]>([]);
  const [own, setOwn] = useState(Boolean(saved && !saved.design)); // showing your own uploaded picture
  const [working, setBusy] = useState<string | null>(null);
  const busy = working ?? (disabled ? "page" : null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const wanted = design.photos.map((p) => p.mediaId).join(",");
  useEffect(() => {
    let live = true;
    void loadThumbFont().then(() => live && setLoaded((n) => n + 1));
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    for (const mediaId of wanted.split(",")) {
      if (!mediaId || images.current.has(mediaId)) continue;
      const img = new Image();
      images.current.set(mediaId, img);
      img.onload = () => setLoaded((n) => n + 1);
      img.onerror = () => {
        images.current.delete(mediaId);
        setError("A product photo couldn't be loaded. Reload the page to try again.");
      };
      img.src = photoUrl(base, mediaId);
    }
  }, [wanted, base]);
  useEffect(() => {
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    drawThumbnail(
      ctx,
      design,
      items.map((it, i) => {
        const img = images.current.get(design.photos[i]?.mediaId ?? "");
        return { name: it.name, score: it.score, image: img?.complete && img.naturalWidth ? img : null };
      }),
    );
  }, [design, items, loaded, own]);

  // "Generate social copy" saved one while this was open: show it, unless you have already changed things here.
  const incoming = saved?.design ? JSON.stringify(startDesign(saved.design, photos, ranking, tall)) : null;
  useEffect(() => {
    if (!incoming) return;
    const before = untouched.current; // read now: the updater below runs after the ref has moved on
    setSavedDesign(incoming);
    setDesign((d) => (JSON.stringify(d) === before ? (JSON.parse(incoming) as ThumbDesign) : d));
    untouched.current = incoming;
  }, [incoming]);

  const words = useMemo(() => [...new Map(design.headline.split(/\s+/).filter((w) => wordKey(w)).map((w) => [wordKey(w), w])).values()], [design.headline]);
  const set = (patch: Partial<ThumbDesign>) => setDesign((d) => ({ ...d, ...patch }));
  const setPhoto = (i: number, patch: Partial<ThumbPhoto>) => setDesign((d) => ({ ...d, photos: d.photos.map((p, k) => (k === i ? { ...p, ...patch } : p)) }));
  const photosLoading = design.photos.some((p) => p.mediaId && !images.current.get(p.mediaId)?.naturalWidth);
  const isSaved = savedDesign === JSON.stringify(design);

  const run = async (key: string, fn: () => Promise<string | null>) => {
    setBusy(key);
    setError(null);
    setNote(null);
    try {
      setNote(await fn());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(null);
    }
  };
  const upload = async (file: Blob, d: ThumbDesign | null) => {
    await saveThumbnail(base, file, d);
    setSavedDesign(d ? JSON.stringify(d) : null);
    setOwn(!d);
    router.refresh();
    return posted ? "Saved. Press “Send thumbnail to YouTube” to update the posted video." : "Saved. It goes to YouTube with the video.";
  };

  const btn = "rounded-xl bg-accent px-4 py-2.5 font-semibold text-white disabled:opacity-40";
  const btn2 = "rounded-xl border px-4 py-2.5 text-center font-medium text-neutral-700 disabled:opacity-40";
  const frame = tall ? "mx-auto block aspect-[9/16] w-full max-w-60 rounded-xl" : "aspect-video w-full rounded-xl";
  const shown = design.layout === "spotlight" ? design.spotlight : null;

  return (
    <section className="space-y-3 border-t pt-3" aria-label="YouTube thumbnail">
      <h3 className="font-semibold">Thumbnail</h3>
      <p className="text-sm text-neutral-500">Made with the copy, for {tall ? "the Short. It shows on your channel page and in search; in the feed people see the video itself" : "the landscape video"}. The AI suggests the words and the look; the
        pictures are your own product photos.</p>
      {!ready && <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">Run migration {tall ? "0031_scan_thumbnail.sql" : "0030_comparison_thumbnail.sql"} in Supabase to save thumbnails.</p>}

      {own && saved ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={saved.url} alt="Your uploaded thumbnail" className={`${frame} object-cover`} />
          <button type="button" className={btn2} onClick={() => setOwn(false)}>
            Design one here instead
          </button>
        </>
      ) : (
        <>
          <canvas ref={canvasRef} width={tall ? TALL_W : THUMB_W} height={tall ? TALL_H : THUMB_H} className={`${frame} bg-neutral-100`} role="img" aria-label={`Thumbnail preview: ${design.headline}`} />
          <button
            type="button"
            className={btn}
            disabled={busy !== null}
            onClick={() =>
              run("ideas", async () => {
                const next = await fetchIdeas(base);
                setIdeas(next);
                set(next[0]);
                return null;
              })
            }
          >
            {busy === "ideas" ? "Thinking…" : ideas.length ? "3 more ideas" : "Get 3 AI ideas"}
          </button>
          {ideas.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {ideas.map((idea, i) => (
                <button key={i} type="button" className={chip(idea.headline === design.headline && idea.layout === design.layout)} onClick={() => set(idea)}>
                  {idea.headline}
                </button>
              ))}
            </div>
          )}

          <label className="block text-sm">
            <span className="text-neutral-500">Headline (2 to 4 words read best on a phone)</span>
            <input value={design.headline} maxLength={HEADLINE_MAX} onChange={(e) => set({ headline: e.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2 font-medium" />
          </label>
          <Group label="Highlighted word">
            {words.map((w) => (
              <button key={w} type="button" className={chip(wordKey(w) === wordKey(design.highlight))} onClick={() => set({ highlight: wordKey(w) === wordKey(design.highlight) ? "" : w })}>
                {w}
              </button>
            ))}
          </Group>
          <Group label="Layout">
            {(Object.entries(layoutsFor(tall)) as [ThumbLayout, string][]).map(([k, label]) => (
              <button key={k} type="button" className={chip(design.layout === k)} onClick={() => set({ layout: k })}>
                {label}
              </button>
            ))}
          </Group>
          <Group label="Colour">
            {(Object.keys(THUMB_PALETTES) as ThumbPalette[]).map((k) => (
              <button key={k} type="button" className={chip(design.palette === k)} onClick={() => set({ palette: k })}>
                <span className="mr-1.5 inline-block size-3 rounded-full align-middle" style={{ background: THUMB_PALETTES[k].bg[0] }} />
                {THUMB_PALETTES[k].label}
              </button>
            ))}
          </Group>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-sm">
              <span className="text-neutral-500">Scores</span>
              <select value={design.scores} onChange={(e) => set({ scores: e.target.value as ThumbScores })} className="mt-1 w-full rounded-lg border px-3 py-2">
                {Object.entries(THUMB_SCORES).map(([k, label]) => (
                  <option key={k} value={k}>{tall && k === "mystery" ? "“?”" : label}</option>
                ))}
              </select>
            </label>
            {shown !== null && (
              <label className="text-sm">
                <span className="text-neutral-500">Big product</span>
                <select value={shown} onChange={(e) => set({ spotlight: Number(e.target.value) })} className="mt-1 w-full rounded-lg border px-3 py-2">
                  {items.map((it) => (
                    <option key={it.n} value={it.n}>{it.n}. {it.name}</option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <details className="rounded-xl border p-3">
            <summary className="cursor-pointer text-sm font-medium">Choose and position photos</summary>
            <div className="mt-3 space-y-4">
              {items.map((it, i) => (
                <div key={it.n} className="space-y-2">
                  <p className="truncate text-sm font-medium">{it.n}. {it.name}</p>
                  {photos[i]?.length ? (
                    <>
                      {photos[i].length > 1 && (
                        <select
                          value={design.photos[i].mediaId ?? ""}
                          onChange={(e) => setPhoto(i, { mediaId: e.target.value, zoom: 1, x: 0.5, y: 0.5 })}
                          className="w-full rounded-lg border px-3 py-2 text-sm"
                          aria-label={`Photo of ${it.name}`}
                        >
                          {photos[i].map((ph) => (
                            <option key={ph.id} value={ph.id}>{ph.label}</option>
                          ))}
                        </select>
                      )}
                      <Slider label="Zoom" min={1} max={3} value={design.photos[i].zoom} onChange={(zoom) => setPhoto(i, { zoom })} />
                      <Slider label="Left / right" min={0} max={1} value={design.photos[i].x} onChange={(x) => setPhoto(i, { x })} />
                      <Slider label="Up / down" min={0} max={1} value={design.photos[i].y} onChange={(y) => setPhoto(i, { y })} />
                    </>
                  ) : (
                    <p className="text-sm text-amber-700">No photo yet. Add one on the scan.</p>
                  )}
                </div>
              ))}
            </div>
          </details>

          <button
            type="button"
            className={`${btn} w-full`}
            disabled={!ready || busy !== null || isSaved || photosLoading}
            onClick={() => run("save", async () => upload(await toJpeg(canvasRef.current!), design))}
          >
            {busy === "save" ? "Saving…" : isSaved ? "Thumbnail saved" : photosLoading ? "Loading photos…" : saved ? "Save (replaces the saved one)" : "Save thumbnail"}
          </button>
        </>
      )}

      <div className="flex flex-wrap gap-2">
        {saved && (
          <a href={saved.downloadUrl} className={btn2}>
            Download saved JPG
          </a>
        )}
        <label className={`${btn2} cursor-pointer ${!ready || busy !== null ? "pointer-events-none opacity-40" : ""}`}>
          {busy === "own" ? "Uploading…" : "Upload my own"}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            disabled={!ready || busy !== null}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void run("own", async () => upload(await ownPicture(file, tall), null));
            }}
          />
        </label>
        {posted && saved && (
          <button
            type="button"
            className={btn2}
            disabled={busy !== null}
            onClick={() =>
              run("youtube", async () => {
                const r = await readJson<{ waiting?: boolean; error?: string }>(await fetch(`${base}/thumbnail/youtube`, { method: "POST" }));
                router.refresh();
                if (r.waiting) return "YouTube is still processing the Short. The thumbnail is sent when it's done; keep this page open or come back later.";
                return "The posted video has the saved thumbnail now. YouTube can take a few minutes to show it.";
              })
            }
          >
            {busy === "youtube" ? "Sending…" : "Send thumbnail to YouTube"}
          </button>
        )}
      </div>
      <p className="text-xs text-neutral-500">To edit in Canva or another photo tool: download it, change it there, then “Upload my own”. It is cropped to {tall ? "1080×1920" : "1280×720"}.</p>
      {note && <p className="text-sm text-green-700">{note}</p>}
      {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
    </section>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={label}>
      <p className="text-sm text-neutral-500">{label}</p>
      <div className="mt-1 flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

function Slider({ label, min, max, value, onChange }: { label: string; min: number; max: number; value: number; onChange: (v: number) => void }) {
  return (
    <label className="flex items-center gap-3 text-sm">
      <span className="w-20 shrink-0 text-neutral-500">{label}</span>
      <input type="range" min={min} max={max} step={0.01} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full" />
    </label>
  );
}
