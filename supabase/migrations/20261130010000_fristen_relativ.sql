-- Fristen relativ zum Termin: Hat ein Termin (noch) kein Datum, merken sich seine
-- Aufgaben den Abstand zum Termin statt eines festen Datums. Bekommt der Termin ein
-- Datum, werden daraus wieder echte Fristen.
alter table public.aufgaben add column if not exists frist_abstand integer;
alter table public.aufgaben add column if not exists frist_zeit time;

-- Sobald eine Aufgabe ein echtes Datum hat, ist der Abstand hinfällig
create or replace function public.frist_abstand_leeren()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  if new.faellig is not null then
    new.frist_abstand := null;
    new.frist_zeit := null;
  end if;
  return new;
end;
$$;
revoke all on function public.frist_abstand_leeren() from public, anon, authenticated;
drop trigger if exists aufgaben_frist_abstand_leeren on public.aufgaben;
create trigger aufgaben_frist_abstand_leeren before insert or update of faellig, frist_abstand on public.aufgaben
  for each row execute function public.frist_abstand_leeren();

-- Termin bekommt ein Datum: Abstände werden zu Fristen.
-- Termin verliert sein Datum: offene Fristen werden zu Abständen.
create or replace function public.termin_fristen_anpassen()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  if old.datum is null and new.datum is not null then
    update public.aufgaben
       set faellig = new.datum + frist_abstand, faellig_zeit = frist_zeit
     where termin_id = new.id and faellig is null and frist_abstand is not null;
  elsif old.datum is not null and new.datum is null then
    update public.aufgaben
       set frist_abstand = faellig - old.datum, frist_zeit = faellig_zeit, faellig_zeit = null, faellig = null
     where termin_id = new.id and faellig is not null and status <> 'erledigt';
  end if;
  return new;
end;
$$;
revoke all on function public.termin_fristen_anpassen() from public, anon, authenticated;
drop trigger if exists termine_fristen_anpassen on public.termine;
create trigger termine_fristen_anpassen after update of datum on public.termine
  for each row execute function public.termin_fristen_anpassen();

-- Duplizieren: Kopie ohne Datum → Aufgaben ohne Datum (mit Abstand);
-- Kopie mit Datum → Fristen aus Datum oder Abstand
create or replace function public.termin_duplizieren(quelle uuid, neues_datum date, neue_start_zeit time without time zone default null, neue_end_zeit time without time zone default null)
returns uuid
language plpgsql
set search_path to ''
as $function$
#variable_conflict use_variable
declare
  q public.termine;
  neu uuid;
  abstand integer;
begin
  select * into q from public.termine where id = quelle;
  if not found then
    raise exception 'Termin nicht gefunden';
  end if;
  abstand := coalesce(neues_datum - q.datum, 0);

  insert into public.termine (titel, datum, bis_datum, start_zeit, end_zeit, ort, beschreibung, projekt_id, extern, zustaendig, link, mit_schichten)
  values (
    q.titel, neues_datum, case when neues_datum is null then null else q.bis_datum + abstand end,
    case when neues_datum is null then null else neue_start_zeit end,
    case when neues_datum is null or neue_start_zeit is null then null else neue_end_zeit end,
    q.ort, q.beschreibung, q.projekt_id, q.extern, q.zustaendig, q.link, q.mit_schichten
  )
  returning id into neu;

  insert into public.aufgaben (titel, beschreibung, zustaendig, zustaendig_extern, faellig, faellig_zeit, frist_abstand, frist_zeit, projekt_id, termin_id, status, created_at)
  select a.titel, a.beschreibung, a.zustaendig, a.zustaendig_extern,
         case
           when neues_datum is null then null
           when a.faellig is not null then a.faellig + abstand
           when a.frist_abstand is not null then neues_datum + a.frist_abstand
         end,
         case
           when neues_datum is null then null
           when a.faellig is not null then a.faellig_zeit
           when a.frist_abstand is not null then a.frist_zeit
         end,
         case
           when neues_datum is not null then null
           when a.faellig is not null and q.datum is not null then a.faellig - q.datum
           when a.faellig is null then a.frist_abstand
         end,
         case
           when neues_datum is not null then null
           when a.faellig is not null and q.datum is not null then a.faellig_zeit
           when a.faellig is null then a.frist_zeit
         end,
         a.projekt_id, neu, 'offen',
         now() + (row_number() over (order by a.created_at, a.id)) * interval '1 millisecond'
  from public.aufgaben a
  where a.termin_id = quelle;

  insert into public.schichten (termin_id, start_zeit, end_zeit, plaetze)
  select neu, s.start_zeit, s.end_zeit, s.plaetze from public.schichten s where s.termin_id = quelle;

  return neu;
end;
$function$;

-- Projekt duplizieren übernimmt die Abstände
create or replace function public.projekt_duplizieren(quelle uuid, neuer_name text, verschiebung_tage integer default 0)
returns uuid
language plpgsql
set search_path to ''
as $function$
#variable_conflict use_variable
declare
  p public.projekte;
  neu uuid;
  t public.termine;
  neuer_termin uuid;
begin
  select * into p from public.projekte where id = quelle;
  if not found then
    raise exception 'Projekt nicht gefunden';
  end if;

  insert into public.projekte (name, beschreibung, zustaendig, in_planung)
  values (coalesce(nullif(trim(neuer_name), ''), p.name || ' (Kopie)'), p.beschreibung, p.zustaendig, p.in_planung)
  returning id into neu;

  for t in select * from public.termine where projekt_id = quelle order by datum, start_zeit loop
    insert into public.termine (titel, datum, bis_datum, start_zeit, end_zeit, ort, beschreibung, projekt_id, extern, zustaendig, link, mit_schichten)
    values (t.titel, t.datum + verschiebung_tage, t.bis_datum + verschiebung_tage,
            t.start_zeit, t.end_zeit, t.ort, t.beschreibung, neu, t.extern, t.zustaendig, t.link, t.mit_schichten)
    returning id into neuer_termin;

    insert into public.aufgaben (titel, beschreibung, zustaendig, zustaendig_extern, faellig, faellig_zeit, frist_abstand, frist_zeit, projekt_id, termin_id, status, created_at)
    select a.titel, a.beschreibung, a.zustaendig, a.zustaendig_extern, a.faellig + verschiebung_tage, a.faellig_zeit, a.frist_abstand, a.frist_zeit,
           case when a.projekt_id = quelle then neu else a.projekt_id end,
           neuer_termin, 'offen',
           now() + (row_number() over (order by a.created_at, a.id)) * interval '1 millisecond'
    from public.aufgaben a
    where a.termin_id = t.id;

    insert into public.schichten (termin_id, start_zeit, end_zeit, plaetze)
    select neuer_termin, s.start_zeit, s.end_zeit, s.plaetze from public.schichten s where s.termin_id = t.id;
  end loop;

  insert into public.aufgaben (titel, beschreibung, zustaendig, zustaendig_extern, faellig, faellig_zeit, projekt_id, termin_id, status, created_at)
  select a.titel, a.beschreibung, a.zustaendig, a.zustaendig_extern, a.faellig + verschiebung_tage, a.faellig_zeit, neu, null, 'offen',
         now() + interval '1 second' + (row_number() over (order by a.created_at, a.id)) * interval '1 millisecond'
  from public.aufgaben a
  where a.projekt_id = quelle
    and (a.termin_id is null
         or a.termin_id not in (select x.id from public.termine x where x.projekt_id = quelle));

  return neu;
end;
$function$;
