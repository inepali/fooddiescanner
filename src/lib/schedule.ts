import { supabase } from "@/lib/supabase";
import { CATEGORY_COOLDOWN_DAYS, SCHEDULE_PLATFORMS, categoryCooldownWarning, suggestSlots, type SchedulePlatform, type Suggestion } from "@/lib/post-schedule";
import { findCategory } from "@/lib/categories";

// Bookings are times you scheduled in Metricool. The app never posts them; they only reserve the slot.
export type Booking = {
  id: string;
  scan_id: string;
  platform: SchedulePlatform;
  run_at: string;
  status: "booked" | "canceled";
};

/** Times already used on a platform: bookings (any scan) plus anything posted from the app in the last day. */
export async function takenTimes(platform: SchedulePlatform, exceptScanId?: string): Promise<Date[]> {
  const db = supabase();
  const { data: booked, error } = await db
    .from("scheduled_posts")
    .select("run_at, scan_id")
    .eq("platform", platform)
    .eq("status", "booked")
    .gte("run_at", new Date(Date.now() - 2 * 86_400_000).toISOString());
  if (error) throw new Error(error.message);
  const { data: posted } = await db
    .from("social_posts")
    .select("created_at")
    .eq("platform", platform)
    .neq("status", "failed")
    .gte("created_at", new Date(Date.now() - 86_400_000).toISOString());
  return [
    ...(booked ?? []).filter((b) => b.scan_id !== exceptScanId).map((b) => new Date(b.run_at as string)),
    ...(posted ?? []).map((p) => new Date(p.created_at as string)),
  ];
}

export async function suggestionsFor(scanId: string): Promise<Record<SchedulePlatform, Suggestion[]>> {
  const out = {} as Record<SchedulePlatform, Suggestion[]>;
  for (const p of SCHEDULE_PLATFORMS) out[p] = suggestSlots(p, new Date(), await takenTimes(p, scanId));
  return out;
}

/** Warns when another scan in the same category was posted or booked within the cooldown (see post-schedule.ts). */
export async function categoryWarning(scanId: string): Promise<string | null> {
  const db = supabase();
  const { data: scan } = await db.from("scans").select("category").eq("id", scanId).maybeSingle();
  const category = (scan?.category as string | null) ?? null;
  if (!category) return null;
  const { data: same } = await db.from("scans").select("id").eq("category", category).neq("id", scanId).limit(500);
  const ids = (same ?? []).map((r) => r.id as string);
  if (ids.length === 0) return null;
  const since = new Date(Date.now() - CATEGORY_COOLDOWN_DAYS * 86_400_000).toISOString();
  const [{ data: posted }, { data: booked }] = await Promise.all([
    db.from("social_posts").select("scan_id, created_at").in("scan_id", ids).neq("status", "failed").gte("created_at", since),
    db.from("scheduled_posts").select("scan_id, run_at").in("scan_id", ids).eq("status", "booked").gte("run_at", since),
  ]);
  // One time per other scan (its latest), so a video posted to three platforms counts once.
  const latest = new Map<string, number>();
  for (const r of posted ?? []) latest.set(r.scan_id as string, Math.max(latest.get(r.scan_id as string) ?? 0, new Date(r.created_at as string).getTime()));
  for (const r of booked ?? []) latest.set(r.scan_id as string, Math.max(latest.get(r.scan_id as string) ?? 0, new Date(r.run_at as string).getTime()));
  const ref = findCategory(category);
  const label = (ref?.sub?.name ?? ref?.aisle.name ?? category).toLowerCase();
  return categoryCooldownWarning(label, [...latest.values()].map((t) => new Date(t)));
}
