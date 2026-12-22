-- Sicherung wiederherstellen: Notizen, Zu-/Absagen und Schicht-Eintragungen gehören jeweils einer
-- Person und lassen sich sonst nur von ihr selbst anlegen. Diese Funktion ergänzt für Admins
-- Fehlendes aus einer Sicherungsdatei. Vorhandenes bleibt unverändert.
-- Rückgabe: Anzahl der Einträge, die nicht zurückgeholt werden konnten.
create or replace function public.sicherung_ergaenzen(daten jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  z record;
  fehlend integer := 0;
begin
  if not public.ist_admin() then
    raise exception 'Nicht erlaubt' using errcode = '42501';
  end if;
  -- Nicht als neue Handlung der wiederherstellenden Person ins Änderungsprotokoll schreiben
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  for z in select * from jsonb_to_recordset(coalesce(daten -> 'notizen', '[]'::jsonb))
             as x(id uuid, termin_id uuid, text text, von uuid, created_at timestamptz, updated_at timestamptz) loop
    begin
      insert into public.notizen (id, termin_id, text, von, created_at, updated_at)
      values (z.id, z.termin_id, z.text, (select p.id from public.profiles p where p.id = z.von), coalesce(z.created_at, now()), z.updated_at)
      on conflict do nothing;
    exception when others then fehlend := fehlend + 1;
    end;
  end loop;

  for z in select * from jsonb_to_recordset(coalesce(daten -> 'rueckmeldungen', '[]'::jsonb))
             as x(termin_id uuid, person uuid, dabei boolean, updated_at timestamptz) loop
    begin
      insert into public.rueckmeldungen (termin_id, person, dabei, updated_at)
      values (z.termin_id, z.person, z.dabei, coalesce(z.updated_at, now()))
      on conflict do nothing;
    exception when others then fehlend := fehlend + 1;
    end;
  end loop;

  for z in select * from jsonb_to_recordset(coalesce(daten -> 'schicht_eintraege', '[]'::jsonb))
             as x(id uuid, schicht_id uuid, person uuid, name text, eingetragen_von uuid, created_at timestamptz) loop
    -- Vorhandenes vorher überspringen, sonst meldet die Platzprüfung „voll“
    continue when exists (select 1 from public.schicht_eintraege e
      where e.id = z.id or (e.schicht_id = z.schicht_id and e.person = z.person));
    begin
      insert into public.schicht_eintraege (id, schicht_id, person, name, eingetragen_von, created_at)
      values (z.id, z.schicht_id, z.person, z.name, (select p.id from public.profiles p where p.id = z.eingetragen_von), coalesce(z.created_at, now()));
    exception when others then fehlend := fehlend + 1;
    end;
  end loop;
  return fehlend;
end;
$$;
revoke execute on function public.sicherung_ergaenzen(jsonb) from public, anon;
grant execute on function public.sicherung_ergaenzen(jsonb) to authenticated;
