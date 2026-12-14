-- WM FIT: tabela dos lembretes (rode uma vez no SQL Editor do Supabase)
create table if not exists public.wmfit_push (
  endpoint text primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  sub jsonb not null,
  prefs jsonb not null default '{}'::jsonb,
  tz text not null default 'America/Sao_Paulo',
  sent jsonb not null default '{}'::jsonb
);
alter table public.wmfit_push enable row level security;
drop policy if exists "wmfit own push" on public.wmfit_push;
create policy "wmfit own push" on public.wmfit_push for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Permissões (projetos novos do Supabase não liberam tabelas automaticamente)
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on public.wmfit_push to authenticated, service_role;
