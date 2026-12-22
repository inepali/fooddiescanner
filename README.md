# Fooddie Scanner

Personal tool: upload an ingredient-label photo plus product media, get a 0–100
ingredient report, an AI-voiced 60s vertical video, and post copy. You download
the video and post it manually. No auth (single user).

## Setup

1. `npm install`
2. Copy `.env.example` to `.env.local` and fill it in.
3. Run `supabase/migrations/0001_init.sql`, `0002_seed_reference_and_allergens.sql` and `0003_lock_down_and_media_bucket.sql` in order in your Supabase SQL editor (0003 enables RLS; files themselves live in Cloudflare R2, see `.env.example`).
4. `npm run dev`, open the app, and upload a label photo.
5. Set `MOCK_AI=true` to try the whole flow for free (silent voice, clips reuse your photos). Turn it off when you add real ElevenLabs and fal.ai keys.
6. `npm test` runs the scoring and parsing unit tests (plain Node, no install needed).

When deploying to Vercel, turn on password protection so nobody else can spend your AI credits.

## Build order

1. Scaffold + database schema (done)
2. Upload screen, label analysis, scoring, report (done; product media upload moves to step 4 because videos exceed Vercel's 4.5 MB request limit and need direct-to-Supabase uploads)
3. Script, AI voice (ElevenLabs), social copy (done)
4. Product photos and animated clips (fal.ai Wan 2.5) (done); video composition with captions (next)
5. Review screen, regenerate, download
6. Later: auto-posting

Spec: see the MVP spec doc in the Claude project.

## Open Food Facts cross-check
After the label is read, the scan is looked up on Open Food Facts (by barcode if one is printed, otherwise by name, accepted only when the ingredient list matches well). Nutri-Score (50%), NOVA (35%) and Green-Score (15%) become an outside score that makes up 40% of the overall score. The report shows both scores, the grades, palm oil, additives and per-100 g nutrients. No key needed. Needs migration `0005_open_food_facts.sql`.

## Voice takes
Every voiceover you generate is kept as a "take" in the R2 videos bucket (`scans/<scan>/voiceovers/`), listed on the Voice tab with a player, Download and Delete. The newest take is selected automatically; press "Use this one" on another to switch (this clears the final video so you can render it again). Generate takes with different voices and Delivery (Natural, Expressive, Steady) to compare. A take is tied to the script it was made for, so after you rewrite the script, older takes are marked "Earlier script" and can't be selected. Needs migration `0006_voiceovers.sql` (also brings existing audio into the list).

## Final video
"Generate video" renders a 1080x1920 (9:16) H.264 MP4 with ffmpeg: clips (or photos with a slow zoom) change with the narration, bold captions are timed to the voice, and a score badge sits at the top. It uses no AI credits. A 60 s video takes about 30 s to render on 2 cores.
- The page shows the stage, a percent bar and elapsed time, with a Cancel button. A render that goes quiet for 3 minutes is marked failed.
- When it finishes, review the video, then press "Generate social copy" for TikTok and Instagram titles, descriptions and hashtags. Edit and save them per platform.
- Runs in the same server via `after()`; the route allows up to 300 s (`maxDuration`). Check your Vercel plan's limit. `npm run dev` on your own machine has no limit.
- ffmpeg is found automatically: `FFMPEG_PATH`, then the `ffmpeg-static` package (installed by `npm install`), then `ffmpeg` on your PATH (macOS: `brew install ffmpeg`). If none is found the Generate video button says so right away. The caption font (DejaVu Sans Bold) lives in `assets/fonts`.
- Source clips are 480p/720p, so the 1080x1920 output is upscaled: text is sharp, footage is not truly 1080p.

## Cost guards

- Clips are 5 seconds each, 480p draft by default ($0.05/s, about $0.25 per clip); 720p final is $0.10/s. 1080p is not offered.
- At most `MAX_CLIPS` (default 4) clips per scan; photos that already have a clip are skipped.
- Voiceover is refused above `MAX_VOICE_CHARS` (default 1800 characters).
- The UI shows the estimated fal.ai cost before you start, and each job's cost is logged in the `jobs` table.

## Social tab: connect Instagram, TikTok and YouTube

The Social tab holds the post copy and, once an account is connected, a **Post** button that sends the final video plus your saved title, description and hashtags.

**Before you start**
1. Set `APP_PASSWORD` (the whole app then asks for it) and `TOKEN_ENCRYPTION_KEY` in Vercel. Connecting is refused without a password, because a connected account can post as you.
2. Set `APP_URL` to your deployed https address. Platforms don't accept `http://localhost` redirects for this.
3. Run migration `0007_social_accounts.sql` (already applied to the linked Supabase project).

**TikTok** (developers.tiktok.com)
- Create an app, add the **Login Kit** and **Content Posting API** products (Direct Post on), request scopes `user.info.basic` and `video.publish`.
- Redirect URI: `https://YOUR-APP/api/social/tiktok/callback`. Put the keys in `TIKTOK_CLIENT_KEY` / `TIKTOK_CLIENT_SECRET`.
- Until TikTok audits your app, posts can only be **private ("Only me")**; choosing anything else returns `unaudited_client_can_only_post_to_private_accounts`. Add your own TikTok account as a target user while the app is in development.

**Instagram** (developers.facebook.com, "Instagram API with Instagram Login")
- Needs a **Business or Creator** Instagram account. Create a Meta app, add the Instagram product, permissions `instagram_business_basic` and `instagram_business_content_publish`.
- Redirect URI: `https://YOUR-APP/api/social/instagram/callback`. Put the id/secret in `INSTAGRAM_APP_ID` / `INSTAGRAM_APP_SECRET`. In development mode, add your account as a tester/role.
- Instagram fetches the video from a short-lived signed R2 link, so the videos bucket must be reachable from the internet (signed URLs are).
- The 60-day token renews itself when you post.

Posts show "processing" until the platform finishes, then flip to posted. A video is never posted twice to the same platform unless you click "Post again". None of the platform calls could be run from the build sandbox; the first real post is the test.

## Barcode instead of a label photo

On the new-scan page (and the phone upload page) use **Scan the barcode instead**: the camera reads the code (Chrome/Edge/Android; iPhone Safari can't yet, so type the digits under the bars), the product and its ingredient list come from Open Food Facts, and **Analyze product** scores that list the same way as a photo. If the product isn't on Open Food Facts or has no ingredient list, photograph the label instead. A label photo, if you add one, takes priority over the barcode list.

## Your own product videos (Video tab)

Upload real footage (MP4, MOV, WebM, up to 150 MB, 6 per scan) on the Video tab. Videos go straight from your browser to the R2 **videos** bucket, because Vercel can't pass files that large through a function, so the bucket needs a CORS rule. In Cloudflare: R2 → your videos bucket → Settings → CORS policy:

```json
[
  {
    "AllowedOrigins": ["https://YOUR-APP.vercel.app", "http://localhost:3000"],
    "AllowedMethods": ["PUT", "GET"],
    "AllowedHeaders": ["content-type"],
    "MaxAgeSeconds": 3600
  }
]
```

When you upload videos, **they are the video**: joined whole, in the order you set (← → arrows under each one), under the voiceover. Nothing is trimmed, and photos and AI clips are left out. Wide or square footage is shown in full over a blurred background instead of being cropped.
- Footage **shorter** than the voiceover is slowed down evenly (never below half speed); if even half speed is too short, the sequence repeats from the first video until the voiceover is covered.
- Footage **longer** than the voiceover plays in full, so the video runs a little past the voice (the audio is padded with silence).
- The videos' own sound is replaced by the voiceover. No AI credits are used.

## Public report page

Public Page tab → **Make public** → Make public. The page `/p/<scan id>` shows the score ring and the full ingredient breakdown, works without the password, and is not indexed by search engines. It's off by default; turning it off makes the link return "not found". When a scan is public, the link is added to the caption when you post from the Social tab.

The video's score is now the same ring as the page header (coloured arc from the top, number in the middle).

## YouTube (Social tab)

1. console.cloud.google.com → new project → **APIs & Services → Library** → enable **YouTube Data API v3**.
2. **OAuth consent screen**: External, add yourself under **Test users**.
3. **Credentials → Create credentials → OAuth client ID → Web application**, redirect URI `https://YOUR-APP/api/social/youtube/callback`.
4. Set `YOUTUBE_CLIENT_ID` and `YOUTUBE_CLIENT_SECRET` in Vercel and redeploy, then **Connect YouTube** on the Connect & Post tab.

The video is uploaded as a Short (`#Shorts` is added). YouTube has no copy of its own: it uses the Instagram title/description/hashtags (TikTok's if there is no Instagram copy). Until Google audits the project, uploads are forced to **private**; each upload uses about 1,600 of the 10,000 free daily quota units.

When the public page is on, its link is inserted right after the "not medical advice" line of every post description.

## Layout

On a scan, the steps (Ingredients, Script, Voice, Video, Social Copy, Public Page, Connect & Post) are a left sidebar on desktop, with a number or a green check for each step and a pulsing dot while something is running. On a phone the sidebar becomes a scrolling bar across the top. The current step is kept in the URL (`#voice`), so a reload keeps your place.

## Score badges on the video

When Open Food Facts has them for the scanned product, the video shows a dark pill bar along the bottom with a colour chip for NOVA, Nutri-Score and Green-Score (left to right), each with a short word like "Ultra-processed" or "Good". Missing metrics are left out. Drawn in `src/lib/badges.ts`.

## Terms and Privacy pages

`/terms` and `/privacy` are public (they skip the password) so TikTok, Google and Meta can open them during app review. Use `https://<your-app-url>/terms` and `/privacy` in the developer app forms. The contact email and date live in `src/components/LegalPage.tsx`.

## Your own lines (Voice tab)

Voice tab → **Your own lines**: keep a list of hooks, "what I did" lines or catchphrases, pick where each is said (start, middle, or just before the closing question) and tick the ones to use. They are woven into the script as extra scenes when you generate a take, so captions and pictures follow. The list is saved in `settings.custom_lines` (migration 0011) and reused on every scan.

## On your phone

The scan page has a bottom bar on phones: ← Back, the current step (tap it for the full step list) and Next →. Fields are 16px so iOS doesn't zoom, and buttons are thumb-sized. It's also installable: open the site in Safari (Share → Add to Home Screen) or Chrome (⋮ → Install app) and it opens full-screen like an app. The manifest and icons stay public so the browser can read them without the password.

## TikTok post settings and "Try this instead"

TikTok posts are always marked AI-generated (`is_aigc`, required for AI voice/clips) and you can pick the cover frame (seconds into the video; the score ring is on screen from the start, so the default 1s works). Comments, duets and stitches stay on. Hashtag suggestions are now 3–5. The script's outro includes a "Try this instead" tip: concrete label rules for a better version of the product, no brands.

## Social copy tabs

Social Copy has a tab each for TikTok, Instagram and YouTube. YouTube now gets its own searchable title, description and 3 hashtags (migration 0012); posting to YouTube uses that copy. Scans written before this fall back to the Instagram text until you press Regenerate.

## Native look

The phone UI follows iOS conventions: system font, grey grouped background, white rounded cards, blue accent, large titles, a bottom tab bar (Scan / History) on the top-level screens, and a back bar ("‹ History") plus the step bar on a scan. Desktop keeps the sidebar. Colours and fonts are tokens in `src/app/globals.css` (`@theme`).

## Score reveal

Rating badges stack top to bottom at the bottom-left. The score ring is on screen from the first frame; the real number and arc appear at the time you pick (right away, the default since Dec 2026 because the score is part of the hook; or 10 s, 15 s, 25 s, or the last 10 s, with a "?" until then). Each rating badge (NOVA, Nutri-Score, Green-Score) pops in the moment the narrator says its name; one never spoken appears with the score. The script prompt asks the AI to name each one once. Videos made earlier must be generated again.

## Single-product videos (65–75 s, Dec 2026)

Videos run past one minute so they qualify for TikTok Creator Rewards. TikTok Studio showed most viewers leaving at 0:01 (3.2 s average on a 49 s video) when the video opened with setup, so the opening always states the finding first.

- **Script:** 170–205 words (aim 185): the finding, up to three best ingredients explained (pros), up to three worst explained (cons), health points, the verdict, a question and a follow line. Setup openers ("Let's read the label", "I flipped it over") are refused. Drafts with problems go back to the model with a list of fixes; after three tries `finishScript` cuts whole sentences until it fits (hand-edited lines are never cut). The editor warns below 170 words, since the video may end under a minute. Renders refuse a voiceover over 90 s (`MAX_VIDEO_SECONDS`).
- **Label facts:** `src/lib/label-facts.ts` works out true opening facts in code (number of added sugars, first ingredient, short list) and removes any false "X is the first ingredient" claim from scripts and captions.
- **Score only:** the NOVA / Nutri-Score / Green-Score cards are no longer burned into scan videos; they stay on the public page. Allergens moved from the voiceover to the captions.
- **After render changes, redeploy the worker** (`worker/README.md`), or videos keep rendering with the old code.
- **New script fields:** `onScreenHook` (big text over the first 3 s, 6 words max, no numbers) and `searchPhrase` (what people type into TikTok search). Both can be edited in "Edit lines". The editor shows words and estimated seconds and turns red past 21 s.
- **Render:** hook text under the score ring for 3 s; a one-line disclaimer under the ring for the last 5 s (the full text is in the YouTube description and the TikTok/Instagram pinned comment); voice normalized to -14 LUFS; uploaded footage stops 1.5 s after the narration. Renders refuse a voiceover over 45 s (`MAX_VIDEO_SECONDS`).
- **Music bed (optional):** drop licensed tracks in `assets/music` (see its README) and they play quietly under the voice, ducked while it speaks.
- **Voice:** new "Punchy" delivery (about 10% faster, livelier). "As cloned" is still the default.
- **Captions:** TikTok's first line is the search phrase plus the score ("Costco Kirkland butter ingredients: 38/100"); the video's closing question becomes the comment prompt; 4–5 hashtags from store / brand / niche / category, never broad ones like #food or #fyp. TikTok and Instagram captions carry a short disclaimer, and the Social tab has a **Copy pinned comment** button with the full one. YouTube Shorts titles are "<Product> Ingredients: <score>/100" and only 2 hashtags (+ #Shorts) go in the description; all tags are still sent as hidden YouTube tags.
- **Posting:** the Best time card warns when another video in the same category was posted or booked within 7 days, and has an "After you post" checklist.
- **Variant log:** each render saves what it was made with (hook style, words, seconds, reveal, music...) in `videos.variant`, for comparing results later. Needs migration `0027_growth_defaults.sql` (also moves the score reveal default to "right away").

## Auto-advance steps

Turn on "Auto-advance steps" at the top of a scan (saved in settings, off by default). After 2 minutes without a tap, the app does the next step for you, in order: script, voice, video (once you have uploaded clips; skipped until then), social copy, public page. A countdown with a Pause button shows what is next. Each step waits its own 2 minutes, a failure stops it, and Connect & Post is never automatic. It only runs while the page is open. AI animation (fal.ai) was removed; upload your own clips on the Video tab.

## Best time to post (Video and Connect & Post tabs)

Once the final video is rendered, the **Best time to post** card (under the video on the Video tab, and on Connect & Post) suggests the next three strong slots for TikTok and YouTube (★ = best), picked from your Metricool "best time to post" data for @fooddiescanner (Eastern time). The scores live in `src/lib/post-schedule.ts` (`BEST_SLOTS`); refresh them from Metricool every few weeks as your own audience data builds up.

- TikTok peaks at 10 AM, noon and 6 PM; YouTube peaks at 4 PM (2–5 PM). Wed and Thu are strongest; weekends score about half.
- Posting is manual: "Copy time", schedule it in Metricool (or use "Post now" at that time), then press **I scheduled it in Metricool**. That only reserves the slot (table `scheduled_posts`); the app never posts it.
- Posts on one platform are kept apart (TikTok 5 h, YouTube 20 h), counting those reservations and anything posted from the app in the last day, so each new video gets the next free slot.

## Comparison videos (New comparison)

**+ New comparison** (sidebar; "Compare" on the phone tab bar) → pick 2 to 4 analyzed scans (search, filter All / Public / Has video) → one page with three steps:
1. **Script & verdict**: the AI writes one ~3-minute script (420-540 words: hook, an intro per product, 3-5 head-to-head rounds, a countdown verdict, outro) and picks a winner and ranking from the facts. Set **Winner** to choose it yourself, then rewrite. Every line is editable; saving edits clears the voice and video.
2. **Voiceover**: one ElevenLabs take with your default (cloned) voice. Guard: `MAX_COMPARE_VOICE_CHARS` (default 4500).
3. **Video**: 1080x1920, 3-5 minutes. Each scene shows the footage of the product it talks about (uploaded videos and member videos, continuing where the last cut stopped; photos with a slow zoom when a product has no video), cuts of at most 9 s, a product label with its score at the top, captions, and the disclaimer at the end. Up to `COMPARE_CLIPS_PER_PRODUCT` (default 3) videos per product are used.

Needs migration `0023_comparisons.sql`. With `RENDER_WORKER_URL` set, the render runs on the worker's new `POST /render-comparison`, so **rebuild and redeploy the worker** (see worker/README.md).

## Post a comparison to YouTube

Comparison page → Social copy → YouTube card → **Post to YouTube**. It uploads the **Landscape (1920×1080)** cut as a regular YouTube video (no `#Shorts`), so render Landscape first. Scan videos keep posting as Shorts. Needs migration `0026_comparison_posts.sql`. Hashtags now sit on their own line just above the disclaimer in every caption (Copy all and Post now).

## YouTube thumbnail (comparison videos)

Comparison page → Social copy: **Generate social copy** also makes and saves a thumbnail (unless one is already saved) and shows it in the YouTube card, where you can edit it. **Get 3 AI ideas** writes three headlines from the script, each with a layout (Versus, Line-up, Spotlight) and colour; everything can be changed by hand with a live preview. Pictures are the scans' own photos (no AI-made packaging), drawn in the browser at 1280×720, so only the ideas use AI credits. **Save thumbnail** stores a JPEG in the R2 images bucket; **Post to YouTube** then sets it on the video. If YouTube refuses it, the video is still posted: fix the cause (custom thumbnails need a phone-verified channel, youtube.com/verify) and press **Send thumbnail to YouTube**. **Upload my own** takes a picture made in Canva or any other tool.

Needs migration `0030_comparison_thumbnail.sql`. No new keys and no need to reconnect YouTube. Headline font: Anton (SIL Open Font License, `public/fonts`).

## Shorts thumbnail (scans)

Scan → Social Copy → **Generate social copy** / **Regenerate** also makes a vertical 1080×1920 thumbnail (unless one is saved), shown on the YouTube tab with the same editor as comparisons: layouts Full photo, Card and Big score, with the scan's score ring. When you post the Short, the post is marked `waiting` and the scan page sends the thumbnail as soon as YouTube has finished processing the video (it ignores one sent earlier). Leave the page open, or open the scan again later and it carries on. Needs migration `0031_scan_thumbnail.sql`.
