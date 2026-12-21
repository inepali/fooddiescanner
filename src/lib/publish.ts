import { supabase } from "@/lib/supabase";
import { HttpError } from "@/lib/http";
import { getMedia, mediaUrl } from "@/lib/storage";
import { liveToken } from "@/lib/social-accounts";
import { getThumbnail } from "@/lib/thumbnail-server";
import { withPublicLink } from "@/lib/public-link";
import { withDisclaimer, withPlatformDisclaimer } from "@/lib/disclaimer";
import { SITE_URL } from "@/lib/site";
import {
  TIKTOK_PRIVACY,
  YOUTUBE_PRIVACY,
  type Platform,
  type YouTubePrivacy,
  youtubeMetadata,
  youtubeProcessing,
  youtubeSetThumbnail,
  youtubeUpload,
  youtubeUrl,
  buildCaption,
  instagramCreateReel,
  tiktokPost,
  type TikTokPrivacy,
} from "@/lib/social-platforms";

export type PublishOptions = { privacy?: string | null; again?: boolean; coverSeconds?: number | null };
export type PublishedRow = { id: string; status: "processing" | "published" | "failed"; platform: Platform; permalink: string | null; thumbnail_state?: "waiting" | "set" | "failed" | null };

// Sends a scan's final video and saved copy to a connected account ("Post now").
// TikTok and YouTube: upload the file. Instagram: gives it a short-lived link to fetch the Reel from.
// Either way the post is "processing" until the platform finishes; the page then polls /api/social/posts/[id].
export async function publishScan(id: string, platform: Platform, opts: PublishOptions = {}): Promise<PublishedRow> {
  const db = supabase();

  const { data: video } = await db
    .from("videos")
    .select("video_path")
    .eq("scan_id", id)
    .not("video_path", "is", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const videoPath = video?.video_path as string | undefined;
  if (!videoPath) throw new HttpError("Render the final video first.");

  // YouTube uses its own copy; scans from before that existed fall back to the Instagram text, else TikTok's.
  const { data: copies } = await db.from("social_copy").select("platform, title, description, hashtags").eq("scan_id", id);
  const copy =
    platform === "youtube"
      ? (copies ?? []).find((c) => c.platform === "youtube") ?? (copies ?? []).find((c) => c.platform === "instagram") ?? (copies ?? []).find((c) => c.platform === "tiktok")
      : (copies ?? []).find((c) => c.platform === platform);
  if (!copy) throw new HttpError("Generate the social copy first.");
  // YouTube carries the full disclaimer; TikTok and Instagram a short note (the full text goes in the pinned comment).
  // A public report page is linked right after it.
  const { data: scan } = await db.from("scans").select("is_public").eq("id", id).maybeSingle();
  const link = scan?.is_public ? `${SITE_URL}/p/${id}` : null;
  const parts = {
    title: copy.title ?? "",
    description: withPublicLink(withPlatformDisclaimer(copy.description ?? "", platform), link),
    hashtags: copy.hashtags ?? [],
  };
  const caption = buildCaption(parts);

  // One post per video per platform unless you explicitly post again.
  const { data: existing } = await db
    .from("social_posts")
    .select("id, status")
    .eq("scan_id", id)
    .eq("platform", platform)
    .eq("video_path", videoPath)
    .in("status", ["processing", "published"]);
  if (existing && existing.length > 0 && !opts.again) {
    throw new HttpError(
      existing.some((p) => p.status === "published")
        ? "This video is already posted there. Choose 'Post again' to send it anyway."
        : "This video is still being processed by the platform.",
      409,
    );
  }

  const { token, externalId } = await liveToken(platform);
  let remoteId: string;
  let privacy: string | null = null;
  let permalink: string | null = null;

  if (platform === "tiktok") {
    privacy = opts.privacy ?? "SELF_ONLY";
    if (!(TIKTOK_PRIVACY as readonly string[]).includes(privacy)) throw new HttpError("Unknown privacy setting.");
    const file = await getMedia("videos", videoPath);
    remoteId = (await tiktokPost(token, file, caption, privacy as TikTokPrivacy, Number(opts.coverSeconds ?? 1))).publishId;
  } else if (platform === "youtube") {
    privacy = opts.privacy ?? "private";
    if (!(YOUTUBE_PRIVACY as readonly string[]).includes(privacy)) throw new HttpError("Unknown privacy setting.");
    const file = await getMedia("videos", videoPath);
    remoteId = await youtubeUpload(token, file, youtubeMetadata(parts, privacy as YouTubePrivacy));
    permalink = youtubeUrl(remoteId);
  } else {
    if (!externalId) throw new HttpError("Reconnect Instagram (account id missing).");
    // Instagram downloads the file itself, possibly several times, so keep the link alive for 2 hours.
    const url = await mediaUrl("videos", videoPath, 7200);
    remoteId = await instagramCreateReel(token, externalId, url, caption);
  }

  // The Short's thumbnail follows once YouTube has processed it (sendScanThumbnail, asked by the scan page).
  const waiting = platform === "youtube" && (await getThumbnail(db, "scans", id)).thumbnail !== null;
  const { data: row, error } = await db
    .from("social_posts")
    .insert({
      scan_id: id,
      platform,
      video_path: videoPath,
      remote_id: remoteId,
      privacy,
      caption,
      // YouTube finishes the upload before answering; the others are checked afterwards.
      ...(platform === "youtube" ? { status: "published", permalink } : {}),
      ...(waiting ? { thumbnail_state: "waiting" } : {}),
    })
    .select(waiting ? "id, status, platform, permalink, thumbnail_state" : "id, status, platform, permalink")
    .single();
  if (error) throw new Error(error.message);
  return row as unknown as PublishedRow;
}

/**
 * Posts a comparison's landscape (1920x1080) cut to YouTube as a regular video, not a Short:
 * no #Shorts tag, and the wide frame keeps YouTube from treating it as one.
 */
export async function publishComparisonYouTube(
  id: string,
  opts: PublishOptions = {},
): Promise<PublishedRow & { thumbnail: "set" | "none" | "failed"; thumbnail_error?: string }> {
  const db = supabase();
  const { data: cmp } = await db.from("comparisons").select("video_path_landscape, social_copy").eq("id", id).maybeSingle();
  if (!cmp) throw new HttpError("Comparison not found.", 404);
  const videoPath = cmp.video_path_landscape as string | null;
  if (!videoPath) throw new HttpError("Render the landscape (1920x1080) video first.");
  const all = cmp.social_copy as Record<string, { title?: string; description?: string; hashtags?: string[] }> | null;
  const copy = all?.youtube ?? all?.instagram ?? null;
  if (!copy) throw new HttpError("Generate the social copy first.");
  const parts = {
    title: copy.title ?? "",
    description: withDisclaimer(copy.description ?? ""),
    hashtags: copy.hashtags ?? [],
  };

  const { data: existing, error: lookupError } = await db
    .from("social_posts")
    .select("id, status")
    .eq("comparison_id", id)
    .eq("platform", "youtube")
    .eq("video_path", videoPath)
    .in("status", ["processing", "published"]);
  // Checked before uploading, so a missing migration can't leave an untracked video on YouTube.
  if (lookupError) throw new HttpError("Run migration 0026_comparison_posts.sql in Supabase first.", 500);
  if (existing && existing.length > 0 && !opts.again) {
    throw new HttpError("This video is already posted to YouTube. Choose 'Post again' to send it anyway.", 409);
  }

  const privacy = opts.privacy ?? "private";
  if (!(YOUTUBE_PRIVACY as readonly string[]).includes(privacy)) throw new HttpError("Unknown privacy setting.");
  const { token } = await liveToken("youtube");
  const file = await getMedia("videos", videoPath);
  const meta = youtubeMetadata(parts, privacy as YouTubePrivacy, false);
  const remoteId = await youtubeUpload(token, file, meta);
  const permalink = `https://www.youtube.com/watch?v=${remoteId}`;

  const { data: row, error } = await db
    .from("social_posts")
    .insert({
      comparison_id: id,
      platform: "youtube",
      video_path: videoPath,
      remote_id: remoteId,
      privacy,
      caption: meta.snippet.description,
      status: "published",
      permalink,
    })
    .select("id, status, platform, permalink")
    .single();
  if (error) throw new Error(error.message);

  // The video is up and recorded by now, so a thumbnail problem is reported but never fails the post.
  const { thumbnail } = await getThumbnail(db, "comparisons", id);
  if (!thumbnail) return { ...(row as PublishedRow), thumbnail: "none" };
  try {
    await youtubeSetThumbnail(token, remoteId, await getMedia("images", thumbnail.path));
    return { ...(row as PublishedRow), thumbnail: "set" };
  } catch (e) {
    return { ...(row as PublishedRow), thumbnail: "failed", thumbnail_error: e instanceof Error ? e.message : "Thumbnail upload failed." };
  }
}

/** Sends the saved thumbnail to the comparison's latest YouTube post, without uploading the video again. */
export async function sendComparisonThumbnail(id: string): Promise<void> {
  const db = supabase();
  const { thumbnail } = await getThumbnail(db, "comparisons", id);
  if (!thumbnail) throw new HttpError("Save a thumbnail first.");
  const { data: post } = await db
    .from("social_posts")
    .select("remote_id")
    .eq("comparison_id", id)
    .eq("platform", "youtube")
    .eq("status", "published")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!post?.remote_id) throw new HttpError("Post the video to YouTube first.");
  const { token } = await liveToken("youtube");
  await youtubeSetThumbnail(token, post.remote_id as string, await getMedia("images", thumbnail.path));
}

/**
 * Sends the saved thumbnail to the scan's latest Short. YouTube ignores it until the Short is processed,
 * so until then this only answers { waiting: true } and the scan page asks again.
 */
export async function sendScanThumbnail(id: string): Promise<{ waiting: boolean }> {
  const db = supabase();
  const { thumbnail } = await getThumbnail(db, "scans", id);
  if (!thumbnail) throw new HttpError("Save a thumbnail first.");
  const { data: post } = await db
    .from("social_posts")
    .select("id, remote_id")
    .eq("scan_id", id)
    .eq("platform", "youtube")
    .eq("status", "published")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!post?.remote_id) throw new HttpError("Post the video to YouTube first.");
  const mark = (thumbnail_state: "waiting" | "set" | "failed") =>
    db.from("social_posts").update({ thumbnail_state, updated_at: new Date().toISOString() }).eq("id", post.id);

  const { token } = await liveToken("youtube");
  // A failed check throws without changing the state, so the page simply tries again.
  const state = await youtubeProcessing(token, post.remote_id as string);
  if (state === "processing") {
    await mark("waiting");
    return { waiting: true };
  }
  if (state !== "ready") {
    await mark("failed");
    throw new HttpError(state === "gone" ? "That Short isn't on YouTube any more." : "YouTube couldn't process that Short, so it has no thumbnail.", 409);
  }
  try {
    await youtubeSetThumbnail(token, post.remote_id as string, await getMedia("images", thumbnail.path));
  } catch (e) {
    await mark("failed");
    throw e;
  }
  await mark("set");
  return { waiting: false };
}
