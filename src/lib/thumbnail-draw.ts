import { BAND_HEX, bandFor } from "./scoring";
import { TALL_H, TALL_W, THUMB_H as H, THUMB_PALETTES, THUMB_W as W, fitHeadline, isTall, wordKey, type ThumbDesign, type ThumbPhoto } from "./thumbnail";

// Draws a thumbnail design on a 1280x720 or, for Shorts, 1080x1920 canvas (browser only).

export type DrawProduct = { name: string; score: number | null; image: HTMLImageElement | null };
type Ctx = CanvasRenderingContext2D;
type Box = { x: number; y: number; w: number; h: number };

export const THUMB_FONT = "Anton";
const font = (size: number) => `${size}px ${THUMB_FONT}, Impact, "Arial Narrow Bold", sans-serif`;
const LINE = 1.16;

let fontReady: Promise<void> | null = null;
/** Loads the headline font once; without it the drawing falls back to Impact. */
export function loadThumbFont(): Promise<void> {
  fontReady ??= new FontFace(THUMB_FONT, "url(/fonts/Anton-Regular.ttf)")
    .load()
    .then((f) => void document.fonts.add(f))
    .catch(() => {});
  return fontReady;
}

/** Fills the box with the photo, cropped to the chosen zoom and position. */
function photo(ctx: Ctx, p: DrawProduct, at: ThumbPhoto, b: Box) {
  if (!p.image || !p.image.naturalWidth) {
    ctx.fillStyle = "#e5e7eb";
    ctx.fillRect(b.x, b.y, b.w, b.h);
    const f = fitHeadline(p.name.toUpperCase(), measure(ctx), { width: b.w * 0.6, height: b.h * 0.4, maxLines: 3, maxSize: 60, lineHeight: LINE });
    ctx.fillStyle = "#6b7280";
    ctx.font = font(f.size);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    f.lines.forEach((l, i) => ctx.fillText(l, b.x + b.w / 2, b.y + b.h / 2 + (i - (f.lines.length - 1) / 2) * f.size * LINE));
    return;
  }
  const iw = p.image.naturalWidth;
  const ih = p.image.naturalHeight;
  const scale = Math.max(b.w / iw, b.h / ih) * at.zoom;
  const sw = b.w / scale;
  const sh = b.h / scale;
  ctx.drawImage(p.image, (iw - sw) * at.x, (ih - sh) * at.y, sw, sh, b.x, b.y, b.w, b.h);
}

function measure(ctx: Ctx) {
  return (s: string) => {
    ctx.font = font(100);
    return ctx.measureText(s).width;
  };
}

function burst(ctx: Ctx, colors: readonly string[], cx: number, cy: number, w = W, h = H) {
  const far = Math.max(w, h);
  const g = ctx.createRadialGradient(cx, cy, 40, cx, cy, far * 0.8);
  g.addColorStop(0, colors[0]);
  g.addColorStop(1, colors[1]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "rgba(255,255,255,0.10)";
  const rays = 18;
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a) * far * 1.5, cy + Math.sin(a) * far * 1.5);
    ctx.lineTo(cx + Math.cos(a + Math.PI / rays) * far * 1.5, cy + Math.sin(a + Math.PI / rays) * far * 1.5);
    ctx.fill();
  }
}

function headline(ctx: Ctx, d: ThumbDesign, box: Box & { maxLines: number; align: "left" | "center"; maxSize?: number }) {
  const pal = THUMB_PALETTES[d.palette];
  const f = fitHeadline(d.headline.toUpperCase(), measure(ctx), { width: box.w, height: box.h, maxLines: box.maxLines, maxSize: box.maxSize ?? 230, lineHeight: LINE });
  if (!f.size) return;
  ctx.font = font(f.size);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const step = f.size * LINE;
  const top = box.y + (box.h - step * f.lines.length) / 2;
  const space = ctx.measureText(" ").width;
  const key = wordKey(d.highlight);
  let marked = false; // only the first match gets the block
  f.lines.forEach((line, i) => {
    let x = box.align === "left" ? box.x : box.x + (box.w - ctx.measureText(line).width) / 2;
    const base = top + step * i + step / 2 + f.size * 0.43; // Anton capitals are about 0.86 of the size
    for (const word of line.split(" ")) {
      const w = ctx.measureText(word).width;
      const hit = !marked && key !== "" && wordKey(word) === key;
      if (hit) {
        marked = true;
        ctx.fillStyle = pal.mark;
        const pad = Math.min(space * 0.45, f.size * 0.09);
        ctx.fillRect(x - pad, base - f.size * 0.93, w + pad * 2, f.size * 1.0);
      }
      ctx.fillStyle = hit ? pal.markText : pal.text;
      ctx.fillText(word, x, base);
      x += w + space;
    }
  });
}

function badge(ctx: Ctx, d: ThumbDesign, score: number | null, cx: number, cy: number, r: number) {
  if (r <= 0 || d.scores === "hidden" || (d.scores === "shown" && score === null)) return;
  const shown = d.scores === "shown" && score !== null;
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.45)";
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 5;
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.lineWidth = r * 0.2;
  ctx.lineCap = "round";
  ctx.strokeStyle = "#e5e5e5";
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.8, 0, Math.PI * 2);
  ctx.stroke();
  if (shown) {
    ctx.strokeStyle = BAND_HEX[bandFor(score)];
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.8, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * score) / 100);
    ctx.stroke();
  }
  ctx.fillStyle = "#111111";
  ctx.font = font(r * (shown && score === 100 ? 0.68 : shown ? 0.85 : 1.05));
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  const text = shown ? String(score) : "?";
  const m = ctx.measureText(text);
  ctx.fillText(text, cx, cy + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
}

/** A photo with a white border and a shadow, tilted like a print on a table. */
function card(ctx: Ctx, d: ThumbDesign, p: DrawProduct, at: ThumbPhoto, b: Box, tilt: number, badgeR: number) {
  const edge = Math.max(8, b.w * 0.03);
  ctx.save();
  ctx.translate(b.x + b.w / 2, b.y + b.h / 2);
  ctx.rotate(tilt);
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.5)";
  ctx.shadowBlur = 34;
  ctx.shadowOffsetY = 12;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
  ctx.restore();
  photo(ctx, p, at, { x: -b.w / 2 + edge, y: -b.h / 2 + edge, w: b.w - edge * 2, h: b.h - edge * 2 });
  ctx.rotate(-tilt);
  badge(ctx, d, p.score, -b.w / 2 + badgeR * 0.75, -b.h / 2 + badgeR * 0.75, badgeR);
  ctx.restore();
}

function versus(ctx: Ctx, d: ThumbDesign, products: DrawProduct[]) {
  const pal = THUMB_PALETTES[d.palette];
  const n = products.length;
  const band = d.headline.trim() ? 196 : 0;
  const slant = 56;
  const colW = W / n;
  const edge = (i: number, y: number) => (i === 0 ? 0 : i === n ? W : i * colW + slant * (0.5 - (y - band) / (H - band)));
  products.forEach((p, i) => {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(edge(i, band), band);
    ctx.lineTo(edge(i + 1, band), band);
    ctx.lineTo(edge(i + 1, H), H);
    ctx.lineTo(edge(i, H), H);
    ctx.clip();
    const x = i === 0 ? 0 : i * colW - slant / 2;
    const right = i === n - 1 ? W : (i + 1) * colW + slant / 2;
    photo(ctx, p, d.photos[i], { x, y: band, w: right - x, h: H - band });
    ctx.restore();
  });
  const mid = band + (H - band) / 2;
  const r = n > 2 ? 46 : 66;
  for (let i = 1; i < n; i++) {
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 12;
    ctx.lineCap = "butt";
    ctx.beginPath();
    ctx.moveTo(edge(i, band - 10), band - 10);
    ctx.lineTo(edge(i, H + 10), H + 10);
    ctx.stroke();
  }
  for (let i = 1; i < n; i++) {
    ctx.beginPath();
    ctx.arc(i * colW, mid, r, 0, Math.PI * 2);
    ctx.fillStyle = "#d70015";
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.font = font(r);
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillText("VS", i * colW, mid + r * 0.43);
  }
  // Bottom left of each product: YouTube puts the video length over the bottom right corner.
  const br = n > 2 ? 52 : 66;
  products.forEach((p, i) => badge(ctx, d, p.score, edge(i, H - br) + br + 24, H - br - 22, br));
  if (band) {
    const g = ctx.createLinearGradient(0, 0, W, 0);
    g.addColorStop(0, pal.bg[0]);
    g.addColorStop(1, pal.bg[1]);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, band);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, band - 6, W, 12);
    headline(ctx, d, { x: 40, y: 6, w: W - 80, h: band - 18, maxLines: 1, align: "center" });
  }
}

function lineup(ctx: Ctx, d: ThumbDesign, products: DrawProduct[]) {
  burst(ctx, THUMB_PALETTES[d.palette].bg, W / 2, H * 0.62);
  const n = products.length;
  const top = d.headline.trim() ? 238 : 60;
  const h = H - top + 30; // the cards run off the bottom edge a little
  const w = Math.min(h * 0.92, (W - 90) / n);
  const gap = (W - w * n) / (n + 1);
  products.forEach((p, i) =>
    card(ctx, d, p, d.photos[i], { x: gap + i * (w + gap), y: top + (i % 2) * 14, w, h }, (i % 2 ? 1 : -1) * 0.035, n > 3 ? 48 : 58),
  );
  headline(ctx, d, { x: 44, y: 14, w: W - 88, h: 200, maxLines: 1, align: "center" });
}

function spotlight(ctx: Ctx, d: ThumbDesign, products: DrawProduct[]) {
  burst(ctx, THUMB_PALETTES[d.palette].bg, W * 0.72, H / 2);
  const big = d.spotlight - 1;
  const others = products.map((_, i) => i).filter((i) => i !== big);
  const textW = 640;
  const w = Math.min(210, (textW - 20 * (others.length - 1)) / others.length);
  const y = H - 236;
  others.forEach((i, k) => card(ctx, d, products[i], d.photos[i], { x: 48 + k * (w + 20), y, w, h: 214 }, (k % 2 ? 1 : -1) * 0.03, 36));
  card(ctx, d, products[big], d.photos[big], { x: 742, y: 40, w: 484, h: 640 }, 0.045, 76);
  headline(ctx, d, { x: 48, y: 24, w: textW, h: y - 60, maxLines: 3, align: "left" });
}

// ---- Tall (Shorts): one product. Nothing important in the bottom 200 px, where YouTube writes the title and views. ----

function tallPhoto(ctx: Ctx, d: ThumbDesign, p: DrawProduct) {
  const pal = THUMB_PALETTES[d.palette];
  const band = d.headline.trim() ? 640 : 0;
  photo(ctx, p, d.photos[0], { x: 0, y: band, w: TALL_W, h: TALL_H - band });
  if (band) {
    const g = ctx.createLinearGradient(0, 0, TALL_W, band);
    g.addColorStop(0, pal.bg[0]);
    g.addColorStop(1, pal.bg[1]);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, TALL_W, band);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, band - 8, TALL_W, 16);
    headline(ctx, d, { x: 60, y: 70, w: TALL_W - 120, h: band - 120, maxLines: 3, maxSize: 330, align: "center" });
  }
  badge(ctx, d, p.score, TALL_W - 230, 1490, 180);
}

function tallCard(ctx: Ctx, d: ThumbDesign, p: DrawProduct) {
  burst(ctx, THUMB_PALETTES[d.palette].bg, TALL_W / 2, 1200, TALL_W, TALL_H);
  const top = d.headline.trim() ? 760 : 400;
  card(ctx, d, p, d.photos[0], { x: 160, y: top, w: 800, h: 960 }, 0.04, 175);
  headline(ctx, d, { x: 60, y: 90, w: TALL_W - 120, h: 530, maxLines: 3, maxSize: 330, align: "center" });
}

function tallScore(ctx: Ctx, d: ThumbDesign, p: DrawProduct) {
  if (d.scores === "hidden" || (d.scores === "shown" && p.score === null)) return tallCard(ctx, d, p);
  burst(ctx, THUMB_PALETTES[d.palette].bg, 340, 900, TALL_W, TALL_H);
  card(ctx, d, p, d.photos[0], { x: 390, y: 930, w: 620, h: 780 }, 0.05, 0);
  badge(ctx, d, p.score, 345, 880, 285);
  headline(ctx, d, { x: 60, y: 90, w: TALL_W - 120, h: 460, maxLines: 2, maxSize: 330, align: "center" });
}

export function drawThumbnail(ctx: Ctx, d: ThumbDesign, products: DrawProduct[]) {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.imageSmoothingQuality = "high";
  if (isTall(d.layout)) ({ photo: tallPhoto, card: tallCard, score: tallScore })[d.layout](ctx, d, products[0]);
  else ({ versus, lineup, spotlight })[d.layout](ctx, d, products);
  ctx.restore();
}

/** The canvas as a JPEG. */
export function toJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't make the picture."))), "image/jpeg", 0.92));
}

/** Your own picture (from Canva, Photoshop, an AI tool...), cropped to the thumbnail size. */
export async function ownPicture(file: File, tall: boolean): Promise<Blob> {
  const bmp = await createImageBitmap(file).catch(() => {
    throw new Error("That picture couldn't be opened. Use a JPEG, PNG or WebP.");
  });
  const canvas = document.createElement("canvas");
  const w = tall ? TALL_W : W;
  const h = tall ? TALL_H : H;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  const s = Math.max(w / bmp.width, h / bmp.height);
  ctx.drawImage(bmp, (w - bmp.width * s) / 2, (h - bmp.height * s) / 2, bmp.width * s, bmp.height * s);
  bmp.close();
  return toJpeg(canvas);
}
