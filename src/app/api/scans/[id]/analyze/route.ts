import { NextResponse } from "next/server";
import { analyzeScan } from "@/lib/analyze-scan";
import { scanCategory } from "@/lib/library";
import { refreshPublicPages } from "@/lib/refresh-public";
import { supabase } from "@/lib/supabase";

export const runtime = "nodejs";
export const maxDuration = 60;

// Anything thrown before the inner try/catch (missing env vars) would otherwise
// come back as an empty 500 and break the browser's res.json().
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const res = await analyzeScan(id);
    // A scan made public before it was analyzed appears once it has a score.
    if (res.ok) refreshPublicPages(id, await scanCategory(supabase(), id));
    return res;
  } catch (err) {
    console.error("POST /api/scans/[id]/analyze failed:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unexpected server error." },
      { status: 500 },
    );
  }
}
