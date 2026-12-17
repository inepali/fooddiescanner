# Background music

Put one or more audio files here (`.mp3`, `.m4a`, `.aac`, `.wav`, `.ogg`) and every scan video gets a quiet music bed under the voice (about -22 dB, pushed down further while the voice speaks). Each scan always gets the same track, so a re-render sounds the same.

- Only use music you have the rights to use in social videos (royalty-free with a licence that covers TikTok, Instagram and YouTube, or tracks you bought for that).
- No files here = no music (the same as before).
- `MUSIC_BED_FILE=/path/to/track.mp3` uses one fixed track instead; `MUSIC_BED=off` turns music off; `MUSIC_DIR` points at another folder.
- The render worker (Cloud Run) needs the files too: they are copied into its image from this folder when you rebuild it.

TikTok and Instagram trending sounds can't be added from here. If you want one, add it in the TikTok or Instagram app at low volume before you publish.
