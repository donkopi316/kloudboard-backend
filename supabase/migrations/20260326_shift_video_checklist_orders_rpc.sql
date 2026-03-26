-- Single-statement shift for checklist order_index when inserting into a section.
-- Used by Nest createChecklistItem (after_header_id path) instead of N per-row updates.

CREATE OR REPLACE FUNCTION public.shift_video_checklist_orders(
  p_video_id uuid,
  p_stage_name text,
  p_from_index integer
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.video_checklist_items
  SET
    order_index = order_index + 1,
    updated_at = now()
  WHERE video_id = p_video_id
    AND stage_name = p_stage_name
    AND order_index >= p_from_index;
$$;

REVOKE ALL ON FUNCTION public.shift_video_checklist_orders(uuid, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.shift_video_checklist_orders(uuid, text, integer) TO service_role;
