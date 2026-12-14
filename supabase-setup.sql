-- WM FIT: tabelas de sincronização (rode uma vez no SQL Editor do Supabase)
create table if not exists public.wmfit_backup (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
create table if not exists public.wmfit_photos (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  date text,
  label text,
  img text not null,
  primary key (user_id, id)
);
alter table public.wmfit_backup enable row level security;
alter table public.wmfit_photos enable row level security;
drop policy if exists "wmfit own backup" on public.wmfit_backup;
drop policy if exists "wmfit own photos" on public.wmfit_photos;
create policy "wmfit own backup" on public.wmfit_backup for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "wmfit own photos" on public.wmfit_photos for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Permissões (projetos novos do Supabase não liberam tabelas automaticamente)
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.wmfit_backup to authenticated;
grant select, insert, update, delete on public.wmfit_photos to authenticated;
