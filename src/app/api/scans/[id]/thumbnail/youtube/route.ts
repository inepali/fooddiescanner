import { handler, json, paramId } from "@/lib/http";
import { requireGuard } from "@/lib/social-accounts";
import { sendScanThumbnail } from "@/lib/publish";

export const runtime = "nodejs";
export const maxDuration = 60;

// Sets the saved thumbnail on the scan's latest Short, or answers { waiting: true } while YouTube is still processing it.
export const POST = handler(async (_req, ctx) => {
  requireGuard();
  return json(await sendScanThumbnail(await paramId(ctx)));
});
