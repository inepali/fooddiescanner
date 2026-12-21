import { handler, json, paramId } from "@/lib/http";
import { requireGuard } from "@/lib/social-accounts";
import { sendComparisonThumbnail } from "@/lib/publish";

export const runtime = "nodejs";
export const maxDuration = 60;

// "Send thumbnail to YouTube": sets the saved thumbnail on the video that is already posted.
export const POST = handler(async (_req, ctx) => {
  requireGuard();
  await sendComparisonThumbnail(await paramId(ctx));
  return json({ ok: true });
});
