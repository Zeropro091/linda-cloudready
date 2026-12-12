-- Fix ad_sponsors table permissions: grant INSERT, UPDATE, DELETE to authenticated users
-- The RLS policies already restrict modifications to is_admin_or_dev(), but table-level GRANT was missing.

GRANT INSERT, UPDATE, DELETE ON public.ad_sponsors TO authenticated;
GRANT ALL ON public.ad_sponsors TO service_role;
