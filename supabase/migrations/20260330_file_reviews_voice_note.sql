-- Optional voice note URL and metadata on drive file reviews and video attachment reviews.

ALTER TABLE public.file_reviews
  ADD COLUMN IF NOT EXISTS voice_note_url text,
  ADD COLUMN IF NOT EXISTS voice_note_mime_type text,
  ADD COLUMN IF NOT EXISTS voice_note_duration_sec numeric(10,3);

ALTER TABLE public.video_attachment_reviews
  ADD COLUMN IF NOT EXISTS voice_note_url text,
  ADD COLUMN IF NOT EXISTS voice_note_mime_type text,
  ADD COLUMN IF NOT EXISTS voice_note_duration_sec numeric(10,3);

COMMENT ON COLUMN public.file_reviews.voice_note_url IS 'Public/signed URL for an optional voice note attached to this review.';
COMMENT ON COLUMN public.video_attachment_reviews.voice_note_url IS 'Public/signed URL for an optional voice note attached to this review.';

NOTIFY pgrst, 'reload schema';
