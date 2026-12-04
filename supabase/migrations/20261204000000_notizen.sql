-- Notizen zu Terminen: einzelne Einträge, die man wie Aufgaben hinzufügt
-- (die bisherige „Notiz“ des Termins heißt jetzt „Beschreibung“).
create table if not exists public.notizen (
  id         uuid primary key default gen_random_uuid(),
  termin_id  uuid not null references public.termine (id) on delete cascade,
  text       text not null check (char_length(btrim(text)) between 1 and 4000),
  von        uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz
);
create index if not exists notizen_termin_idx on public.notizen (termin_id, created_at);

alter table public.notizen enable row level security;

drop policy if exists "Vorstand sieht Notizen" on public.notizen;
create policy "Vorstand sieht Notizen" on public.notizen
  for select to authenticated using ((select public.ist_vorstand()));
drop policy if exists "Vorstand schreibt Notizen" on public.notizen;
create policy "Vorstand schreibt Notizen" on public.notizen
  for insert to authenticated with check ((select public.ist_vorstand()) and von = (select auth.uid()));
drop policy if exists "Eigene Notizen ändern" on public.notizen;
create policy "Eigene Notizen ändern" on public.notizen
  for update to authenticated
  using ((select public.ist_vorstand()) and (von = (select auth.uid()) or (select public.ist_admin())))
  with check ((select public.ist_vorstand()) and (von = (select auth.uid()) or (select public.ist_admin())));
drop policy if exists "Eigene Notizen löschen" on public.notizen;
create policy "Eigene Notizen löschen" on public.notizen
  for delete to authenticated
  using ((select public.ist_vorstand()) and (von = (select auth.uid()) or (select public.ist_admin())));

grant select, insert, update, delete on public.notizen to authenticated;

-- Geändert-Zeitpunkt; Verfasser und Termin bleiben fest
create or replace function public.notiz_aendern()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.von := old.von;
  new.termin_id := old.termin_id;
  new.created_at := old.created_at;
  if new.text is distinct from old.text then new.updated_at := now(); end if;
  return new;
end;
$$;
revoke all on function public.notiz_aendern() from public, anon, authenticated;
drop trigger if exists notizen_aendern on public.notizen;
create trigger notizen_aendern before update on public.notizen
  for each row execute function public.notiz_aendern();

-- Änderungsprotokoll
create or replace function public.notiz_protokollieren()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  wer uuid := auth.uid();
  zeile public.notizen := coalesce(new, old);
  t public.termine;
begin
  if wer is null or pg_trigger_depth() > 1 then return null; end if;
  if tg_op = 'UPDATE' and new.text is not distinct from old.text then return null; end if;
  select * into t from public.termine where id = zeile.termin_id;
  if not found then return null; end if;
  insert into public.protokoll (person, art, aktion, titel, kontext, objekt_id, felder)
  values (wer, 'Notiz',
          case tg_op when 'INSERT' then 'hinzugefügt' when 'UPDATE' then 'geändert' else 'gelöscht' end,
          t.titel, left(zeile.text, 80), t.id, '{}');
  return null;
end;
$$;
revoke all on function public.notiz_protokollieren() from public, anon, authenticated;
drop trigger if exists notizen_protokollieren on public.notizen;
create trigger notizen_protokollieren after insert or update or delete on public.notizen
  for each row execute function public.notiz_protokollieren();

-- Live-Aktualisierung
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notizen') then
    alter publication supabase_realtime add table public.notizen;
  end if;
end;
$$;
