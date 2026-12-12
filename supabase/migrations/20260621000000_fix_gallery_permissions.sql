-- Fix gallery table permissions: grant INSERT and DELETE to authenticated users
-- The RLS policies already restrict by role (admin/dev/poster), but the GRANT was missing.

grant insert, delete on public.gallery to authenticated;
