-- Grant schema usage to anon and authenticated roles
grant usage on schema public to anon, authenticated;

-- Public readable tables (anon + authenticated can SELECT)
grant select on public.articles      to anon, authenticated;
grant select on public.gallery       to anon, authenticated;
grant select on public.categories    to anon, authenticated;
grant select on public.tags          to anon, authenticated;
grant select on public.article_tags  to anon, authenticated;
grant select on public.authors       to anon, authenticated;
grant select on public.media         to anon, authenticated;
grant select on public.ad_sponsors   to anon, authenticated;

-- Profiles: authenticated users manage their own row (RLS enforces ownership)
grant select, insert, update on public.profiles to authenticated;

-- Bookmarks: authenticated users only
grant select, insert, delete on public.bookmarks to authenticated;

-- Quota requests: authenticated users submit, admins review
grant select, insert on public.quota_requests to authenticated;

-- Financial analytics: authenticated read (admin writes handled by service_role)
grant select on public.financial_transactions to authenticated;

-- Sequences (needed for INSERT on tables with serial/bigserial PKs)
grant usage on all sequences in schema public to anon, authenticated;
