-- Termine in Planung: noch ohne Datum. Sie stehen nur beim Projekt,
-- nicht in der Terminliste und nicht im Kalender-Abo (der Feed filtert nach Datum).
alter table public.termine alter column datum drop not null;

alter table public.termine drop constraint if exists ohne_datum_ohne_zeiten;
alter table public.termine add constraint ohne_datum_ohne_zeiten
  check (datum is not null or (bis_datum is null and start_zeit is null and end_zeit is null));

-- Wird das Projekt gelöscht, wären Termine ohne Datum nirgends mehr zu sehen: mit löschen
create or replace function public.planungstermine_mit_projekt_loeschen()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  delete from public.termine where projekt_id = old.id and datum is null;
  return old;
end;
$$;
revoke all on function public.planungstermine_mit_projekt_loeschen() from public, anon, authenticated;

drop trigger if exists projekt_planungstermine_loeschen on public.projekte;
create trigger projekt_planungstermine_loeschen before delete on public.projekte
  for each row execute function public.planungstermine_mit_projekt_loeschen();

-- Duplizieren eines Termins ohne Datum: Fristen der Aufgaben bleiben, wie sie sind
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

  insert into public.aufgaben (titel, beschreibung, zustaendig, zustaendig_extern, faellig, faellig_zeit, projekt_id, termin_id, status, created_at)
  select a.titel, a.beschreibung, a.zustaendig, a.zustaendig_extern, a.faellig + abstand, a.faellig_zeit, a.projekt_id, neu, 'offen',
         now() + (row_number() over (order by a.created_at, a.id)) * interval '1 millisecond'
  from public.aufgaben a
  where a.termin_id = quelle;

  insert into public.schichten (termin_id, start_zeit, end_zeit, plaetze)
  select neu, s.start_zeit, s.end_zeit, s.plaetze from public.schichten s where s.termin_id = quelle;

  return neu;
end;
$function$;
