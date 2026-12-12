-- Allow service_role full access for server-side operations (daily generator, schedulers)
grant all on public.articles   to service_role;
grant all on public.authors    to service_role;
grant all on public.categories to service_role;
grant all on public.profiles   to service_role;
grant usage on all sequences in schema public to service_role;

-- Allow authenticated users to write their own articles (RLS enforces ownership)
grant insert, update, delete on public.articles to authenticated;
grant select, update on public.authors to authenticated;
