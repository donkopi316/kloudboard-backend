# Kloudboard backend (NestJS)

## Video attachment grid previews (ffmpeg)

`GET /api/projects/:projectId/videos/:videoId/attachments/:attachmentId/image` returns a **JPEG poster** for `video/*` attachments by running **ffmpeg** against a short-lived presigned read URL. This keeps the browser from downloading large MP4 byte ranges just to show a thumbnail.

**Bundled binary:** The `ffmpeg-static` npm dependency ships a platform-specific ffmpeg binary. After `npm install`, no system ffmpeg is required in most environments.

**Override:** Set `FFMPEG_PATH` to use a system-installed ffmpeg instead (e.g. custom codecs or Alpine musl builds).

**Production / Docker:** Ensure the Node image matches the architecture the `ffmpeg-static` binary expects (typically `linux-x64` glibc). If the bundled binary fails at runtime, install ffmpeg in the image and set `FFMPEG_PATH=/usr/bin/ffmpeg` (or equivalent).

**Failure mode:** If ffmpeg is missing or extraction fails, the endpoint returns **503** and the frontend falls back to client-side video frame capture.
