import { handler, json, paramId } from "@/lib/http";
import { requireGuard } from "@/lib/social-accounts";
import { publishComparisonYouTube } from "@/lib/publish";

export const runtime = "nodejs";
export const maxDuration = 300; // a 3-5 minute 1080p file takes longer to send than a Short

// "Post to YouTube": uploads the comparison's landscape cut as a regular video (see src/lib/publish.ts).
export const POST = handler(async (req, ctx) => {
  requireGuard();
  const id = await paramId(ctx);
  const body = (await req.json().catch(() => ({}))) as { privacy?: string; again?: boolean };
  return json(await publishComparisonYouTube(id, { privacy: body.privacy, again: body.again }));
});
