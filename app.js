// Vorstands-App – Termine, Aufgaben, Unterpunkte & Projekte
// Läuft ohne Build-Schritt direkt im Browser (z. B. auf GitHub Pages).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cfg = window.VORSTAND_CONFIG || {};
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

const TITEL = cfg.titel || "Vorstand";
document.title = TITEL;
$$(".app-titel").forEach((h) => (h.textContent = TITEL));
// Tipp auf den App-Namen oben führt zur Startseite (Termine)
$(".kopf .app-titel").addEventListener("click", () => wechsleSeite("termine"));

// ------------------------------------------------------------------
//  Kleine Helfer
// ------------------------------------------------------------------
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const pad = (n) => String(n).padStart(2, "0");
const isoTag = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const heute = () => isoTag(new Date());
const alsDatum = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const endeVorBeginn = (start, ende) => !!(start && ende && ende.slice(0, 5) < start.slice(0, 5));
const ENDE_VOR_BEGINN = "Das Ende liegt vor dem Beginn. Geht der Termin über Mitternacht, trag bei „Geht über mehrere Tage?“ den letzten Tag ein.";
const tageBis = (s) => Math.round((alsDatum(s) - alsDatum(heute())) / 86400000);
const uhr = (t) => (t ? t.slice(0, 5) : "");

const fmtWochentag = new Intl.DateTimeFormat("de-DE", { weekday: "short" });
const fmtMonat = new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric" });
const fmtZahl = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", year: "2-digit" });
const wochentag = (s) => fmtWochentag.format(alsDatum(s)).replace(".", "");
// Platzsparend: "Fr., 28.05.27" bzw. "28.05.27"
const kurzesDatum = (s) => (s ? fmtZahl.format(alsDatum(s)) : "Datum offen");
const langesDatum = (s) => (s ? `${wochentag(s)}.,\u00a0${kurzesDatum(s)}` : "Datum steht noch nicht fest");
// Infoblöcke, die nur als Ganzes umbrechen: "👤 Almut · 📅 nächster Termin: Sa., 28.11.26"
// Der Trennpunkt gehört zum folgenden Block und verschwindet, wenn dieser in einer neuen Zeile beginnt (CSS)
const bloecke = (teile) => {
  const da = teile.filter(Boolean);
  return da.length ? `<span class="bloecke">${da.map((t) => `<span class="glied"><span class="block">${t}</span></span>`).join(" ")}</span>` : "";
};

const plusTage = (s, n) => { const d = alsDatum(s); d.setDate(d.getDate() + n); return isoTag(d); };
const tageZwischen = (von, bis) => {
  const [a, b] = [von, bis].map((x) => { const [y, m, d] = x.split("-").map(Number); return Date.UTC(y, m - 1, d); });
  return Math.round((b - a) / 86400000);
};
const plusJahr = (s) => { const d = alsDatum(s); d.setFullYear(d.getFullYear() + 1); return isoTag(d); };

const leer = (v) => { const x = (v ?? "").trim(); return x === "" ? null : x; };
const nachText = (feld) => (x, y) => String(x[feld] ?? "").localeCompare(String(y[feld] ?? ""), "de");

let meldungTimer;
// Einfarbige Symbole (statt bunter Emojis), Farbe kommt aus dem Text
const SYMBOLE = {
  ort: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
  personen: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c.6-3.2 2.9-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="16.8" cy="9.5" r="2.5"/><path d="M15.6 14.3c2.3-.4 4.4 1.1 4.9 4.2"/>',
  notiz: '<path d="M5 5h14a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 17h-8l-4.5 3.5V17H5a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 5 5z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
  hoch: '<path d="M12 19V5M6.5 10.5L12 5l5.5 5.5"/>',
  runter: '<path d="M12 5v14M6.5 13.5L12 19l5.5-5.5"/>',
  zurueck: '<path d="M14.5 5.5L8 12l6.5 6.5"/>',
  extern: '<path d="M8 16L17 7M9.5 7H17v7.5"/>',
  warnung: '<path d="M12 4.5l8.5 15h-17z"/><path d="M12 10.5v4"/><circle cx="12" cy="17.2" r=".6" class="voll"/>',
  stift: '<path d="M4.5 19.5l1-4L15.8 5.2a2 2 0 0 1 2.9 0l.1.1a2 2 0 0 1 0 2.9L8.5 18.5z"/><path d="M14 7l3 3"/>',
  sortieren: '<path d="M8 19V5M4.5 8.5L8 5l3.5 3.5M16 5v14M12.5 15.5L16 19l3.5-3.5"/>',
  start: '<path d="M8.5 5.8v12.4a.8.8 0 0 0 1.2.7l9.6-6.2a.8.8 0 0 0 0-1.4L9.7 5.1a.8.8 0 0 0-1.2.7z"/>',
  nehmen: '<circle cx="10" cy="8.5" r="3.5"/><path d="M3.5 20c.7-3.7 3.3-5.6 6.5-5.6 1.3 0 2.5.3 3.5.9M18 13v6M15 16h6"/>',
  rueck: '<path d="M9 13.5L4.5 9 9 4.5"/><path d="M4.5 9H14a5.5 5.5 0 0 1 0 11h-3"/>',
  wieder: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v4h4"/>',
  archiv: '<rect x="3.5" y="4.5" width="17" height="4.5" rx="1.2"/><path d="M5 9v9a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 18V9M10 13h4"/>',
  buch: '<path d="M12 6.8C10 5.3 7.5 4.8 4 4.8v13c3.5 0 6 .5 8 2 2-1.5 4.5-2 8-2v-13c-3.5 0-6 .5-8 2zM12 6.8v13"/>',
  sichern: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14"/>',
  laden: '<path d="M12 15V4M7.5 8.5L12 4l4.5 4.5M5 19.5h14"/>',
  ordner: '<path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h3.8l2 2h7.2a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
  kalender: '<rect x="3.5" y="5" width="17" height="15.5" rx="3.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  person: '<circle cx="12" cy="8.5" r="3.6"/><path d="M5 20c.8-3.9 3.6-6 7-6s6.2 2.1 7 6"/>',
  kopie: '<rect x="8.5" y="8.5" width="12" height="12" rx="2.8"/><path d="M15.5 8.5V6a2.5 2.5 0 0 0-2.5-2.5H6A2.5 2.5 0 0 0 3.5 6v7A2.5 2.5 0 0 0 6 15.5h2.5"/>',
  haken: '<rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="M8 12.3l2.7 2.7L16.2 9.3"/>',
};
const ico = (name) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${SYMBOLE[name]}</svg>`;

// Meldungen liegen immer ganz oben: Sie wandern in das oberste offene Fenster (dort sind auch
// ihre Knöpfe bedienbar) und stehen als „popover“ über allem anderen.
const meldungEl = $("#meldung");
if (meldungEl.showPopover) meldungEl.popover = "manual";
function meldungPlatz(ruhig = false) {
  const ziel = window.__oberstesFenster?.() || document.body;
  if (meldungEl.hidden && meldungEl.parentElement === ziel) return;
  if (ruhig) meldungEl.classList.add("ruhig");      // beim Umziehen nicht noch einmal hereingleiten
  if (meldungEl.showPopover && meldungEl.matches(":popover-open")) meldungEl.hidePopover();
  if (meldungEl.parentElement !== ziel) ziel.append(meldungEl);
  if (meldungEl.showPopover && !meldungEl.hidden) meldungEl.showPopover();
  if (ruhig) requestAnimationFrame(() => requestAnimationFrame(() => meldungEl.classList.remove("ruhig")));
}
window.__meldungPlatz = () => { if (!meldungEl.hidden) meldungPlatz(true); };

function meldungWeg() {
  clearTimeout(meldungTimer);
  if (meldungEl.showPopover && meldungEl.matches(":popover-open")) meldungEl.hidePopover();
  meldungEl.hidden = true;
}
// aktion: { text: "Rückgängig", tun: () => … }
function meldung(text, fehler = false, aktion = null) {
  meldungEl.hidden = false;
  meldungPlatz();
  meldungEl.textContent = text;
  meldungEl.classList.toggle("fehler-meldung", fehler);
  if (aktion) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = aktion.text;
    b.addEventListener("click", () => { meldungWeg(); aktion.tun(); });
    meldungEl.append(b);
  }
  clearTimeout(meldungTimer);
  meldungTimer = setTimeout(meldungWeg, aktion ? 8000 : fehler ? 6000 : 3000);
}

// ---------- Speichern bei offenem Fenster ----------
// Das Fenster bleibt stehen, bis alles gespeichert ist. Bei einem Fehler sind alle Eingaben noch da.
function speichernMit(dialog, speichern) {
  dialog._speichern = async (knopf) => {
    if (dialog._laeuft) return;
    dialog._laeuft = Date.now();
    dialog.classList.add("speichert");
    document.activeElement?.blur?.();
    const beschriftung = knopf?.innerHTML;
    const timer = setTimeout(() => { if (knopf) knopf.textContent = "Speichert …"; }, 250);
    try {
      await speichern();
    } catch (err) {
      console.error(err);
      meldung("Speichern hat nicht geklappt. Bitte noch einmal versuchen.", true);
    } finally {
      clearTimeout(timer);
      if (knopf) knopf.innerHTML = beschriftung;
      dialog._laeuft = 0;
      dialog.classList.remove("speichert");
    }
  };
}

// ---------- Ungespeicherte Eingaben schützen ----------
// Beim Öffnen wird der Stand aller Felder gemerkt; X, Wischen, Zurück, Esc und Klick auf den
// Hintergrund fragen nach, wenn sich etwas geändert hat.
const abbild = (d) => JSON.stringify([
  $$("input, select, textarea", d).map((f) => (f.type === "checkbox" ? f.checked : f.dataset.vorschlag ? "" : f.value)),
  d.id === "dialog-termin" && !bearbeiteterTermin ? [entwurfPunkte, entwurfNotizen] : null,
]);
const standMerken = (d) => { d._stand = abbild(d); };
function darfSchliessen(d) {
  if (d._laeuft && Date.now() - d._laeuft < 10000) { meldung("Wird noch gespeichert …"); return false; }
  const notizFeld = $("[data-notiz-feld]", d);
  const geaendert = (d._stand != null && abbild(d) !== d._stand) ||
    (notizFeld && notizFeld.value.trim() !== (S.notizen || []).find((n) => n.id === notizFeld.dataset.notizFeld)?.text);
  return !geaendert || confirm("Deine Eingaben sind noch nicht gespeichert. Trotzdem schließen?");
}
window.__darfSchliessen = darfSchliessen;

// Auf Handys nicht von selbst ins Textfeld springen (sonst klappt die Tastatur auf)
const istTouch = () => matchMedia("(pointer: coarse)").matches;

// X oben rechts schließt jedes Fenster, ohne zu speichern
document.addEventListener("click", (e) => {
  const zu = e.target.closest("[data-schliessen]");
  if (!zu) return;
  const d = zu.closest("dialog");
  if (darfSchliessen(d)) d.close("abbrechen");
});

// Am Computer: Klick auf den abgedunkelten Hintergrund schließt das Fenster wie das X.
// Nur wenn der Klick auch draußen begonnen hat (nicht beim Markieren von Text im Fenster).
let klickStart = null;
const ausserhalb = (dialog, e) => {
  const r = dialog.getBoundingClientRect();
  return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
};
document.addEventListener("pointerdown", (e) => {
  klickStart = e.target instanceof HTMLDialogElement && e.pointerType === "mouse" && ausserhalb(e.target, e) ? e.target : null;
});
document.addEventListener("click", (e) => {
  const d = e.target;
  if (!(d instanceof HTMLDialogElement) || !d.open || klickStart !== d || !ausserhalb(d, e)) return;
  klickStart = null;
  const x = d.querySelector("[data-schliessen]");
  if (x) x.click(); else d.close("abbrechen");
});

const wenigBewegung = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
// Inhalt weich wechseln, z. B. nach dem Speichern vom Formular zur Ansicht
function sanftZeigen(el, x = 0, y = 8) {
  if (!el) return;
  el.animate(
    wenigBewegung() ? [{ opacity: 0 }, { opacity: 1 }]
      : [{ opacity: 0, transform: `translate(${x}px, ${y}px)` }, { opacity: 1, transform: "none" }],
    { duration: wenigBewegung() ? 150 : 320, easing: "cubic-bezier(.32,.72,0,1)" });
}

function zeige(id) {
  for (const x of ["laden", "anmeldung", "app"]) $("#" + x).hidden = x !== id;
}

// ------------------------------------------------------------------
//  Verbindung zu Supabase
// ------------------------------------------------------------------
if (!cfg.supabaseUrl || cfg.supabaseUrl.includes("DEIN-PROJEKT")) {
  zeige("anmeldung");
  $("#form-email").hidden = true;
  const f = $("#anmelde-fehler");
  f.textContent = "Die App ist noch nicht eingerichtet: Bitte in config.js die Supabase-Adresse und den Schlüssel eintragen.";
  f.hidden = false;
  throw new Error("config.js nicht ausgefüllt");
}

const sb = createClient(cfg.supabaseUrl, cfg.supabaseKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    // "implicit", damit der Link aus der E-Mail auch in einem anderen
    // Browser funktioniert als dem, in dem der Code angefordert wurde.
    flowType: "implicit",
  },
});

const S = {
  userId: null,
  ich: null,
  profile: [],
  termine: [],
  aufgaben: [],
  projekte: [],
  rueckmeldungen: [],
  schichten: [],
  schichtEintraege: [],
  aboToken: null,
  aboTokenTeilen: null,
  zeitraum: "kommend",
  filter: "meine", // Aufgaben öffnen mit den eigenen
  projektFilter: "",
  projektOffen: null,
  projektArchiv: false,   // Projekt-Archiv (abgeschlossene Projekte) geöffnet
  sortieren: false,       // ↑/↓ auf dem Aufgabenboard und im Projekt
  listen: {},             // zuletzt angezeigte Reihenfolgen (für ↑/↓)
  seite: localStorage.getItem("vorstand-seite") || "termine",
  kanal: null,
};

// Angezeigt wird überall nur der Vorname. Haben zwei denselben Vornamen,
// kommt der Anfangsbuchstabe des Nachnamens dazu ("Anna M.").
function anzeigeNamen(profile) {
  const teile = (p) => (p.name || "").trim().split(/\s+/).filter(Boolean);
  const vor = (p) => teile(p)[0] || "(ohne Namen)";
  const anzahl = {};
  for (const p of profile) anzahl[vor(p).toLowerCase()] = (anzahl[vor(p).toLowerCase()] || 0) + 1;
  const namen = {};
  for (const p of profile) {
    const t = teile(p);
    namen[p.id] = anzahl[vor(p).toLowerCase()] > 1 && t.length > 1
      ? `${t[0]} ${t[t.length - 1][0].toUpperCase()}.`
      : vor(p);
  }
  return namen;
}
let namenCache = { quelle: null, namen: {} };
const nameVon = (id) => {
  if (!id || !S.profile.some((x) => x.id === id)) return null;
  if (namenCache.quelle !== S.profile) namenCache = { quelle: S.profile, namen: anzeigeNamen(S.profile) };
  return namenCache.namen[id];
};
const terminVon = (id) => (id ? S.termine.find((t) => t.id === id) || null : null);
const projektVon = (id) => (id ? S.projekte.find((p) => p.id === id) || null : null);
// Unterpunkte erben das Projekt ihres Termins
const projektIdVonAufgabe = (a) => a.projekt_id || terminVon(a.termin_id)?.projekt_id || null;
// Reihenfolge: eigene Position (automatisch nach Datum, von Hand änderbar)
const nachPosition = (x, y) =>
  (x.position ?? Infinity) - (y.position ?? Infinity) || String(x.created_at).localeCompare(String(y.created_at));
// „In Arbeit“ steht immer vor „Offen“, Erledigtes zuletzt; innerhalb davon die eigene Reihenfolge
const STATUS_RANG = { in_arbeit: 0, offen: 1, erledigt: 2 };
const nachStatusUndPosition = (x, y) => (STATUS_RANG[x.status] ?? 1) - (STATUS_RANG[y.status] ?? 1) || nachPosition(x, y);
const unterpunkteVon = (terminId) =>
  S.aufgaben.filter((a) => a.termin_id === terminId).sort(nachStatusUndPosition);

// ------------------------------------------------------------------
//  Anmeldung per E-Mail-Code (kein Passwort)
// ------------------------------------------------------------------
const anmeldeFehler = (text) => {
  const f = $("#anmelde-fehler");
  f.textContent = text || "";
  f.hidden = !text;
};

function zeigeCodeSchritt(email) {
  $("#form-email").hidden = true;
  $("#form-code").hidden = false;
  $("#email-anzeige").textContent = email;
  $("#code").value = "";
  $("#code").focus();
}

function zeigeEmailSchritt() {
  localStorage.removeItem("vorstand-login-email");
  $("#form-code").hidden = true;
  $("#form-email").hidden = false;
  anmeldeFehler("");
}

function zeigeAnmeldung() {
  zeige("anmeldung");
  const gemerkt = localStorage.getItem("vorstand-login-email");
  if (gemerkt) zeigeCodeSchritt(gemerkt); else zeigeEmailSchritt();
}

$("#form-email").addEventListener("submit", async (e) => {
  e.preventDefault();
  anmeldeFehler("");
  const knopf = e.submitter; if (knopf) knopf.disabled = true;
  const email = $("#email").value.trim().toLowerCase();
  const { error } = await sb.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: false, emailRedirectTo: location.origin + location.pathname },
  });
  if (knopf) knopf.disabled = false;
  if (error) {
    const m = error.message || "";
    if (/signup|not allowed|not found/i.test(m)) {
      anmeldeFehler("Diese E-Mail-Adresse ist nicht freigeschaltet. Bitte wende dich an die Person, die die App betreut.");
    } else if (/seconds|rate|security purposes/i.test(m)) {
      anmeldeFehler("Bitte warte eine Minute und versuche es dann noch einmal.");
    } else {
      anmeldeFehler("Das hat nicht geklappt: " + m);
    }
    return;
  }
  localStorage.setItem("vorstand-login-email", email);
  zeigeCodeSchritt(email);
});

$("#form-code").addEventListener("submit", async (e) => {
  e.preventDefault();
  anmeldeFehler("");
  const knopf = e.submitter; if (knopf) knopf.disabled = true;
  const email = localStorage.getItem("vorstand-login-email");
  const token = $("#code").value.replace(/\D/g, "");
  const { error } = await sb.auth.verifyOtp({ email, token, type: "email" });
  if (knopf) knopf.disabled = false;
  if (error) {
    anmeldeFehler("Der Code stimmt nicht oder ist abgelaufen. Prüfe die neueste E-Mail oder fordere einen neuen Code an.");
  }
});

$("#andere-email").addEventListener("click", zeigeEmailSchritt);

$("#abmelden").addEventListener("click", async () => {
  await sb.auth.signOut();
  localStorage.removeItem("vorstand-login-email");
});

sb.auth.onAuthStateChange((_event, session) => {
  // Laut Supabase keine weiteren Aufrufe direkt im Callback → kurz entkoppeln
  setTimeout(() => sitzungGeaendert(session), 0);
});

async function sitzungGeaendert(session) {
  if (!session) {
    S.userId = null;
    stoppeLive();
    zeigeAnmeldung();
    return;
  }
  if (S.userId === session.user.id) return;
  S.userId = session.user.id;
  localStorage.removeItem("vorstand-login-email");
  await starteApp();
}

// ------------------------------------------------------------------
//  Daten laden
// ------------------------------------------------------------------
async function ladeProfile() {
  const { data, error } = await sb.from("profiles").select("id,name,email,aktiv,admin").order("name", { nullsFirst: false });
  if (error) throw error;
  S.profile = data;
  S.ich = data.find((p) => p.id === S.userId) || null;
}

async function ladeInhalte() {
  const [t, a, p, r, sc, se, no] = await Promise.all([
    sb.from("termine").select("*").order("datum").order("start_zeit", { nullsFirst: true }),
    sb.from("aufgaben").select("*").order("position", { nullsFirst: false }).order("created_at"),
    sb.from("projekte").select("*").order("name"),
    sb.from("rueckmeldungen").select("termin_id,person,dabei"),
    sb.from("schichten").select("id,termin_id,start_zeit,end_zeit,plaetze").order("start_zeit"),
    sb.from("schicht_eintraege").select("id,schicht_id,person,name,created_at").order("created_at"),
    sb.from("notizen").select("id,termin_id,text,von,created_at,updated_at").order("created_at"),
  ]);
  // Rückmeldungen und Schichten sind Zusatz: Fehlt eine Tabelle o. Ä., läuft der Rest trotzdem
  S.rueckmeldungen = r.error ? [] : r.data;
  S.schichten = sc.error ? [] : sc.data;
  S.schichtEintraege = se.error ? [] : se.data;
  S.notizen = no.error ? [] : no.data;
  for (const x of [r, sc, se, no]) if (x.error) console.error(x.error);
  if (t.error) throw t.error;
  if (a.error) throw a.error;
  if (p.error) throw p.error;
  S.termine = t.data;
  S.aufgaben = a.data;
  S.projekte = p.data;
}

async function ladeAbo() {
  const { data } = await sb.from("kalender_abo").select("id,token");
  S.aboToken = data?.find((x) => x.id === 1)?.token || null;
  S.aboTokenTeilen = data?.find((x) => x.id === 2)?.token || null;
  zeichneAbo();
}

// Kein Netz o. Ä.: Man bleibt angemeldet und kann es einfach noch einmal versuchen
function ladenFehlgeschlagen() {
  $("#laden-text").textContent = "Die Daten konnten nicht geladen werden. Bist du mit dem Internet verbunden?";
  $("#laden-nochmal").hidden = false;
  zeige("laden");
}
$("#laden-nochmal").addEventListener("click", starteApp);
window.addEventListener("online", () => { if (!$("#laden").hidden && !$("#laden-nochmal").hidden && S.userId) starteApp(); });

async function starteApp() {
  if (!S.userId) return location.reload();
  $("#laden-text").textContent = "Einen Moment …";
  $("#laden-nochmal").hidden = true;
  zeige("laden");
  try {
    await ladeProfile();
    if (!S.ich || !S.ich.aktiv) {
      zeige("anmeldung");
      zeigeEmailSchritt();
      anmeldeFehler("Dein Zugang ist nicht (mehr) freigeschaltet.");
      await sb.auth.signOut();
      return;
    }
    await Promise.all([ladeInhalte(), ladeAbo()]);
  } catch (err) {
    console.error(err);
    ladenFehlgeschlagen();
    return;
  }
  zeige("app");
  zeichneAlles();
  wechsleSeite(S.seite);
  starteLive();
  if (!S.ich.name) {
    wechsleSeite("mehr");
    $("#mein-name").focus();
    meldung("Willkommen! Trag bitte zuerst deinen Vornamen ein.");
  }
  oeffneDirektlink();
}

// Link aus dem Handy-Kalender (…/?termin=ID oder …/?aufgabe=ID) öffnet den Eintrag
function oeffneDirektlink() {
  const q = new URLSearchParams(location.search);
  const tId = q.get("termin");
  const aId = q.get("aufgabe");
  if (!tId && !aId) return;
  history.replaceState(null, "", location.pathname);
  if (tId) {
    const t = terminVon(tId);
    wechsleSeite("termine");
    if (t) oeffneTermin(t); else meldung("Diesen Termin gibt es nicht mehr.", true);
  } else {
    const a = S.aufgaben.find((x) => x.id === aId);
    wechsleSeite("aufgaben");
    if (a) oeffneAufgabe(a); else meldung("Diese Aufgabe gibt es nicht mehr.", true);
  }
}

// Live: Änderungen der anderen erscheinen sofort
let nachladenTimer;
function nachladen() {
  clearTimeout(nachladenTimer);
  nachladenTimer = setTimeout(async () => {
    try { await ladeInhalte(); zeichneAlles(); } catch (e) { console.error(e); }
  }, 300);
}

async function neuLadenUndZeichnen() {
  try { await ladeInhalte(); } catch (e) { console.error(e); }
  zeichneAlles();
}

function starteLive() {
  stoppeLive();
  S.kanal = sb
    .channel("vorstand")
    .on("postgres_changes", { event: "*", schema: "public", table: "termine" }, nachladen)
    .on("postgres_changes", { event: "*", schema: "public", table: "aufgaben" }, nachladen)
    .on("postgres_changes", { event: "*", schema: "public", table: "projekte" }, nachladen)
    .on("postgres_changes", { event: "*", schema: "public", table: "rueckmeldungen" }, nachladen)
    .on("postgres_changes", { event: "*", schema: "public", table: "schichten" }, nachladen)
    .on("postgres_changes", { event: "*", schema: "public", table: "schicht_eintraege" }, nachladen)
    .on("postgres_changes", { event: "*", schema: "public", table: "notizen" }, nachladen)
    .subscribe();
}
function stoppeLive() {
  if (S.kanal) { sb.removeChannel(S.kanal); S.kanal = null; }
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && S.userId && !$("#app").hidden) nachladen();
});

// ------------------------------------------------------------------
//  Navigation
// ------------------------------------------------------------------
const SEITEN = ["termine", "aufgaben", "projekte", "mehr", "archiv"];

function wechsleSeite(seite) {
  if (!SEITEN.includes(seite)) seite = "termine";
  const vorher = S.seite;
  if (seite !== vorher) projektScroll.length = 0;
  S.seite = seite;
  localStorage.setItem("vorstand-seite", seite);
  for (const s of SEITEN) $("#seite-" + s).hidden = s !== seite;
  const reiter = seite === "archiv" ? "mehr" : seite;
  $$(".leiste button").forEach((b) => {
    b.classList.toggle("aktiv", b.dataset.seite === reiter);
    if (b.dataset.seite === reiter) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });
  window.scrollTo(0, 0);
  if (seite !== vorher) {
    // Unterseite „Archiv“ schiebt sich seitlich herein, die Bereiche im Dock blenden weich über
    const x = seite === "archiv" ? 36 : vorher === "archiv" && seite === "mehr" ? -36 : 0;
    sanftZeigen($("#seite-" + seite), x, 0);
  }
  if (seite === "mehr") ladeProtokoll();
  if (seite === "archiv") archivStart();
}

// ------------------------------------------------------------------
//  Archiv: frühere Texte durchsuchen, lesen und kopieren (nur lesen)
// ------------------------------------------------------------------
const QUELLEN = {
  hallo: "Hallo Bad Krozingen", website: "Website", presse: "Pressemitteilung",
  antrag: "Antrag / Rede", bz: "Badische Zeitung",
};
const A = { zuletzt: null, alleGeladen: false, laedt: false, ergebnisse: null, begriff: "", anfrage: 0, offen: null, scroll: 0 };
const archivFelder = "id, datum, quelle, titel, link";
const ARCHIV_SEITE = 20;

async function archivStart() {
  if (A.offen) return;
  if (!A.zuletzt) {
    $("#archiv-liste").innerHTML = `<li class="klein">Wird geladen …</li>`;
    await archivWeiterLaden();
  }
  zeichneArchivListe();
}

// Lädt die nächsten 20 Texte (neueste zuerst) für die Übersicht
async function archivWeiterLaden() {
  if (A.laedt || A.alleGeladen) return;
  A.laedt = true;
  const von = A.zuletzt ? A.zuletzt.length : 0;
  const { data, error } = await sb.from("texte").select(archivFelder)
    .order("datum", { ascending: false }).order("id", { ascending: false })
    .range(von, von + ARCHIV_SEITE - 1);
  A.laedt = false;
  if (error) {
    if (!A.zuletzt) $("#archiv-liste").innerHTML = `<li class="klein">Das Archiv konnte nicht geladen werden.</li>`;
    else meldung("Weitere Texte konnten nicht geladen werden.", true);
    return;
  }
  A.zuletzt = (A.zuletzt || []).concat(data);
  if (data.length < ARCHIV_SEITE) A.alleGeladen = true;
}

function archivEintrag(t) {
  const auszug = t.auszug
    ? `<span class="archiv-auszug">${esc(t.auszug.replace(/\s+/g, " ").trim()).replace(/«/g, "<mark>").replace(/»/g, "</mark>")}</span>`
    : "";
  return `<li><button class="archiv-eintrag" data-archiv="${t.id}" type="button">
    <span class="archiv-quelle">${esc(kurzesDatum(t.datum))} · ${esc(QUELLEN[t.quelle] || t.quelle)}</span>
    <span class="archiv-titel">${esc(t.titel)}</span>${auszug}</button></li>`;
}

function zeichneArchivListe() {
  const suche = A.begriff.length >= 2;
  const liste = suche ? A.ergebnisse : A.zuletzt;
  const hinweis = $("#archiv-hinweis");
  hinweis.hidden = !suche;
  if (!liste) hinweis.textContent = "Suche läuft …";
  else hinweis.textContent = liste.length === 0 ? "Nichts gefunden. Vielleicht mit einem anderen Wort?"
    : liste.length === 1 ? "1 Text gefunden" : `${liste.length >= 50 ? "Mehr als 50" : liste.length} Texte gefunden`;
  if (suche) {
    $("#archiv-liste").innerHTML = (liste || []).map(archivEintrag).join("");
  } else {
    // Übersicht nach Datum: kleine Zwischenüberschrift für jeden Monat
    let monat = "";
    $("#archiv-liste").innerHTML = (liste || []).map((t) => {
      const m = fmtMonat.format(alsDatum(t.datum));
      const kopf = m !== monat ? `<li class="archiv-monat">${esc(m)}</li>` : "";
      monat = m;
      return kopf + archivEintrag(t);
    }).join("");
  }
  $("#archiv-mehr").hidden = suche || !A.zuletzt || A.alleGeladen;
}

async function archivMehrZeigen() {
  if (A.laedt || A.alleGeladen || A.begriff.length >= 2) return;
  const knopf = $("#archiv-mehr");
  knopf.textContent = "Wird geladen …";
  await archivWeiterLaden();
  knopf.textContent = "Weitere Texte laden";
  zeichneArchivListe();
}
$("#archiv-mehr").addEventListener("click", archivMehrZeigen);
// Lädt automatisch nach, sobald man unten angekommen ist
if ("IntersectionObserver" in window) {
  new IntersectionObserver((eintraege) => {
    if (eintraege.some((e) => e.isIntersecting) && S.seite === "archiv" && !A.offen) archivMehrZeigen();
  }, { rootMargin: "300px" }).observe($("#archiv-mehr"));
}

let archivTimer;
$("#archiv-suche").addEventListener("input", (e) => {
  A.begriff = e.target.value.trim();
  clearTimeout(archivTimer);
  if (A.begriff.length < 2) { A.ergebnisse = null; return zeichneArchivListe(); }
  A.ergebnisse = null;
  zeichneArchivListe();
  archivTimer = setTimeout(archivSuchen, 300);
});
$("#archiv-suche").addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); clearTimeout(archivTimer); archivSuchen(); e.target.blur(); }
});

async function archivSuchen() {
  const begriff = A.begriff;
  if (begriff.length < 2) return;
  const nr = ++A.anfrage;
  const { data, error } = await sb.rpc("texte_suchen", { begriff, anzahl: 50 });
  if (nr !== A.anfrage) return;               // inzwischen weitergetippt
  if (error) { meldung("Die Suche hat nicht geklappt.", true); A.ergebnisse = []; }
  else A.ergebnisse = data || [];
  zeichneArchivListe();
}

$("#archiv-liste").addEventListener("click", (e) => {
  const b = e.target.closest("[data-archiv]");
  if (b) oeffneArchivText(Number(b.dataset.archiv));
});

async function oeffneArchivText(id) {
  const { data: t, error } = await sb.from("texte").select("id, datum, quelle, titel, text, link").eq("id", id).single();
  if (error || !t) return meldung("Der Text konnte nicht geladen werden.", true);
  A.offen = t;
  A.scroll = window.scrollY;
  const bz = t.quelle === "bz";
  $("#archiv-text-quelle").textContent = `${langesDatum(t.datum)} · ${QUELLEN[t.quelle] || t.quelle}`;
  $("#archiv-text-titel").textContent = t.titel;
  const absaetze = (t.text || "").split(/\n{2,}/).map((x) => x.trim()).filter(Boolean);
  $("#archiv-text-inhalt").innerHTML = absaetze.length
    ? absaetze.map((x) => `<p>${esc(x).replace(/\n/g, "<br>")}</p>`).join("")
    : `<p class="klein">Zu diesem Beitrag gibt es nur Bilder. Den Beitrag findest du über den Link.</p>`;
  if (bz) $("#archiv-text-inhalt").insertAdjacentHTML("beforeend",
    `<p class="klein">Der BZ-Artikel selbst ist urheberrechtlich geschützt und steht deshalb nicht im Archiv – oben steht nur unsere Kurzbeschreibung.</p>`);
  $("#archiv-kopieren").hidden = bz || absaetze.length === 0;
  const original = $("#archiv-original");
  original.hidden = !t.link;
  if (t.link) original.href = t.link;
  original.innerHTML = `${bz ? "Bei der BZ lesen" : t.quelle === "hallo" ? "Im E-Paper ansehen" : "Original öffnen"} ${ico("extern")}`;
  $("#archiv-liste-bereich").hidden = true;
  $("#archiv-text").hidden = false;
  sanftZeigen($("#archiv-text"), 36, 0);
  $("#archiv-zurueck").innerHTML = `${ico("zurueck")} Archiv`;
  window.scrollTo(0, 0);
}

function schliesseArchivText() {
  A.offen = null;
  $("#archiv-text").hidden = true;
  $("#archiv-liste-bereich").hidden = false;
  $("#archiv-zurueck").innerHTML = `${ico("zurueck")} Mehr`;
  window.scrollTo(0, A.scroll);
  sanftZeigen($("#archiv-liste-bereich"), -36, 0);
}
$("#archiv-text-zurueck").addEventListener("click", schliesseArchivText);
$("#archiv-zurueck").addEventListener("click", () => {
  if (A.offen) schliesseArchivText();
  else wechsleSeite("mehr");
});
$("#archiv-oeffnen").addEventListener("click", () => wechsleSeite("archiv"));

$("#archiv-kopieren").addEventListener("click", async () => {
  const t = A.offen;
  if (!t) return;
  const text = `${t.titel}\n\n${t.text.replace(/\n*\((Auch erschienen in „Hallo Bad Krozingen“[^)]*|Datum ungefähr)\)\s*$/, "").trim()}`;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text; document.body.append(ta); ta.select();
    document.execCommand("copy"); ta.remove();
  }
  meldung("Text kopiert.");
});

// ------------------------------------------------------------------
//  Änderungsprotokoll (nur für Konten mit admin = true)
// ------------------------------------------------------------------
const FELDNAMEN = {
  titel: "Titel", name: "Name", datum: "Datum", bis_datum: "Enddatum", start_zeit: "Uhrzeit", end_zeit: "Uhrzeit",
  ort: "Ort", beschreibung: "Beschreibung", projekt_id: "Projekt", zustaendig: "Zuständig", zustaendig_extern: "Zuständig",
  faellig: "Frist", faellig_zeit: "Frist", termin_id: "Termin", status: "Status", extern: "extern", gehoert_zu: "Verknüpfung",
  abgeschlossen: "abgeschlossen", in_planung: "in Planung", link: "Link", mit_schichten: "Schichten",
};
const ARTIKEL = { Termin: "den Termin", Aufgabe: "die Aufgabe", Unterpunkt: "die Aufgabe", Projekt: "das Projekt" };

function protokollSatz(e) {
  const wer = e.person ? nameVon(e.person) : "Jemand";
  const titel = e.titel ? `„${e.titel}“` : "";
  if (e.art === "Rückmeldung") {
    const was = { zugesagt: "zugesagt", abgesagt: "abgesagt", "zurückgenommen": "die Rückmeldung zurückgenommen" }[e.aktion] || e.aktion;
    return e.aktion === "zurückgenommen" ? `${wer} hat bei ${titel} ${was}` : `${wer} hat für ${titel} ${was}`;
  }
  if (e.art === "Notiz") {
    const was = { "hinzugefügt": "eine Notiz hinzugefügt", "geändert": "eine Notiz geändert", "gelöscht": "eine Notiz gelöscht" }[e.aktion] || e.aktion;
    return `${wer} hat bei ${titel} ${was}${e.kontext ? `: „${e.kontext}${e.kontext.length >= 80 ? " …" : ""}“` : ""}`;
  }
  if (e.art === "Schicht") {
    const wen = e.felder?.length ? e.felder[0] : "sich";   // Helfer ohne App stehen mit Namen im Feld "felder"
    return `${wer} hat ${wen} bei ${titel}${e.kontext ? ` für ${e.kontext}` : ""} ${e.aktion === "eingetragen" ? "eingetragen" : "ausgetragen"}`;
  }
  const anzahl = e.anzahl > 1;
  const objekt = anzahl
    ? `${e.anzahl} ${e.art === "Unterpunkt" ? "Aufgaben" : e.art === "Aufgabe" ? "Aufgaben" : e.art + "e"}`
    : `${ARTIKEL[e.art] || e.art} ${titel}`;
  const ort = e.kontext ? ` im Termin „${e.kontext}“` : "";
  const verb = {
    angelegt: "angelegt", "geändert": "geändert", "gelöscht": "gelöscht", erledigt: "erledigt",
    angefangen: "angefangen", wieder_offen: "wieder geöffnet", "übernommen": "übernommen",
  }[e.aktion] || e.aktion;
  const felder = [...new Set((e.felder || []).map((f) => FELDNAMEN[f] || f))];
  return `${wer} hat ${objekt}${ort} ${verb}${felder.length ? ` (${felder.join(", ")})` : ""}`;
}

// Gleiche Vorgänge derselben Person kurz hintereinander zusammenfassen
// (z. B. beim Duplizieren eines Termins mit vielen Unterpunkten)
function protokollBuendeln(liste) {
  const aus = [];
  for (const e of liste) {
    const v = aus[aus.length - 1];
    if (v && e.art !== "Rückmeldung" && e.art !== "Schicht" && v.art === e.art && v.aktion === e.aktion && v.person === e.person &&
        v.kontext === e.kontext && v.aktion !== "geändert" &&
        Math.abs(new Date(v.zeit) - new Date(e.zeit)) < 120000) {
      v.anzahl = (v.anzahl || 1) + 1;
    } else aus.push({ ...e });
  }
  return aus;
}

let protokollEintraege = [];

// Eintrag aus dem Protokoll öffnen
function oeffneAusProtokoll(e) {
  const weg = () => meldung("Das gibt es inzwischen nicht mehr.", true);
  if (e.art === "Termin" || e.art === "Rückmeldung" || e.art === "Schicht" || e.art === "Notiz") {
    const t = terminVon(e.objekt_id);
    return t ? oeffneTermin(t) : weg();
  }
  if (e.art === "Aufgabe" || e.art === "Unterpunkt") {
    const a = S.aufgaben.find((x) => x.id === e.objekt_id);
    if (!a) return weg();
    // Mehrere Unterpunkte auf einmal: den Termin mit der ganzen Liste öffnen
    if (e.anzahl > 1 && a.termin_id && terminVon(a.termin_id)) return oeffneTermin(terminVon(a.termin_id));
    return oeffneAufgabe(a);
  }
  if (e.art === "Projekt") {
    if (!S.projekte.some((p) => p.id === e.objekt_id)) return weg();
    S.projektOffen = e.objekt_id;
    wechsleSeite("projekte");
    zeichneProjekte();
  }
}
$("#protokoll-liste").addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-protokoll]");
  if (b) oeffneAusProtokoll(protokollEintraege[Number(b.dataset.protokoll)]);
});

async function ladeProtokoll() {
  const karte = $("#protokoll-karte");
  karte.hidden = !S.ich?.admin;
  if (!S.ich?.admin) return;
  const seit = new Date(Date.now() - 3 * 86400000).toISOString();
  const { data, error } = await sb.from("protokoll").select("*").gte("zeit", seit).order("zeit", { ascending: false }).limit(500);
  if (error) { console.error(error); $("#protokoll-liste").innerHTML = `<li class="klein">Konnte nicht geladen werden.</li>`; return; }
  const liste = protokollBuendeln(data);
  protokollEintraege = liste;
  $("#protokoll-liste").innerHTML = liste.length
    ? liste.map((e, i) => {
        const d = new Date(e.zeit);
        const tag = isoTag(d);
        const zeit = `${kurzesDatum(tag)}, ${pad(d.getHours())}:${pad(d.getMinutes())}\u00a0Uhr`;
        const inhalt = `<span class="protokoll-zeit">${esc(zeit)},</span> ${esc(protokollSatz(e))}`;
        return `<li>${e.objekt_id && e.aktion !== "gelöscht"
          ? `<button type="button" class="protokoll-knopf" data-protokoll="${i}">${inhalt}</button>`
          : inhalt}</li>`;
      }).join("")
    : `<li class="klein">In den letzten drei Tagen hat sich nichts geändert.</li>`;
}
$$(".leiste button").forEach((b) =>
  b.addEventListener("click", () => {
    // Nochmal auf "Projekte" tippen führt zurück zur Übersicht
    if (b.dataset.seite === "projekte" && S.seite === "projekte" && (S.projektOffen || S.projektArchiv)) {
      S.projektOffen = null;
      S.projektArchiv = false;
      zeichneProjekte();
    }
    // Beim Öffnen der Aufgaben zuerst die eigenen zeigen
    if (b.dataset.seite === "aufgaben" && S.seite !== "aufgaben") setzeFilter("meine");
    wechsleSeite(b.dataset.seite);
  }),
);

$$("[data-zeitraum]").forEach((b) =>
  b.addEventListener("click", () => {
    S.zeitraum = b.dataset.zeitraum;
    $$("[data-zeitraum]").forEach((x) => { x.classList.toggle("aktiv", x === b); x.setAttribute("aria-pressed", String(x === b)); });
    zeichneTermine();
  }),
);
function setzeFilter(filter) {
  S.filter = filter;
  $$("[data-filter]").forEach((x) => {
    x.classList.toggle("aktiv", x.dataset.filter === filter);
    x.setAttribute("aria-pressed", String(x.dataset.filter === filter));
  });
  if (S.aufgaben) zeichneAufgaben();
}
$$("[data-filter]").forEach((b) => b.addEventListener("click", () => setzeFilter(b.dataset.filter)));
$("#aufgaben-projekt").addEventListener("change", (e) => {
  S.projektFilter = e.target.value;
  zeichneAufgaben();
});

// Aufgeklappte Bereiche („Erledigt“, „Vergangene Termine“) bleiben beim Neuzeichnen offen
const aufgeklappt = new Set();
const klapp = (name) => `data-klapp="${name}"${aufgeklappt.has(name) ? " open" : ""}`;
document.addEventListener("toggle", (e) => {
  const name = e.target.dataset?.klapp;
  if (name && e.target.isConnected) aufgeklappt[e.target.open ? "add" : "delete"](name);
}, true);

function zeichneAlles() {
  zeichneTermine();
  zeichneAufgaben();
  zeichneProjekte();
  zeichneMehr();
  if (dT.open) terminFensterAuffrischen();
}

// Offenes Terminfenster auf den neuesten Stand bringen (z. B. wenn sich jemand anderes einträgt)
function terminFensterAuffrischen() {
  if (bearbeiteterTermin && terminModus === "ansicht") {
    const t = terminVon(bearbeiteterTermin.id);
    if (!t) {
      $("#t-neuer-punkt").value = ""; $("#t-neue-notiz").value = "";
      dT.close("abbrechen");
      return meldung("Dieser Termin wurde inzwischen gelöscht.", true);
    }
    bearbeiteterTermin = t;
    terminKopfZeichnen(t);
    zeichneRueckmeldung(t);
  }
  zeichneUnterpunkte();
  if (!notizInBearbeitung) zeichneNotizen(); // eine gerade bearbeitete Notiz nicht überschreiben
}

// Projekt öffnen: schiebt sich von rechts herein; zurück geht es an dieselbe Stelle der Liste
const projektScroll = [];
function projektZeigen(id) {
  projektScroll.push(window.scrollY);
  S.projektOffen = id;
  zeichneProjekte();
  window.scrollTo(0, 0);
  sanftZeigen($("#projekt-detail"), 36, 0);
}

// Alle Klicks im Inhalt an einer Stelle: Karten, Knöpfe, Aktionen
$(".inhalt").addEventListener("click", (e) => {
  const ziel = e.target;

  const duplT = ziel.closest("[data-dupl-termin]");
  if (duplT) return oeffneTerminDuplizieren(terminVon(duplT.dataset.duplTermin));
  const duplP = ziel.closest("[data-dupl-projekt]");
  if (duplP) return oeffneProjektDuplizieren(projektVon(duplP.dataset.duplProjekt));

  const tun = ziel.closest("[data-tun]");
  const karte = tun?.closest("[data-id]");
  if (tun && karte) {
    const a = S.aufgaben.find((x) => x.id === karte.dataset.id);
    if (a) aufgabenAktion(a, tun.dataset.tun, karte.dataset.liste);
    return;
  }

  const termin = ziel.closest("[data-termin]");
  if (termin) return oeffneTermin(terminVon(termin.dataset.termin));

  const frist = ziel.closest("[data-aufgabe]");
  if (frist) return oeffneAufgabe(S.aufgaben.find((x) => x.id === frist.dataset.aufgabe));

  const projekt = ziel.closest("[data-projekt]");
  if (projekt) return projektZeigen(projekt.dataset.projekt);

  const aktion = ziel.closest("[data-aktion]")?.dataset.aktion;
  const p = projektVon(S.projektOffen);
  switch (aktion) {
    case "neuer-termin": return oeffneTermin(null);
    case "neue-aufgabe": return oeffneAufgabe(null, { projekt_id: S.projektFilter || null });
    case "neues-projekt": return oeffneProjekt(null);
    case "neue-planung": return oeffneProjekt(null, { in_planung: true });
    case "projekt-starten": return p && projektStarten(p);
    case "projekte-zurueck":
      // Aus einem archivierten Projekt zurück ins Archiv, sonst zur Übersicht
      if (!S.projektOffen || !p?.abgeschlossen) S.projektArchiv = false;
      S.projektOffen = null; zeichneProjekte(); window.scrollTo(0, projektScroll.pop() || 0);
      return sanftZeigen(S.projektArchiv ? $("#projekt-archiv") : $("#projekte-uebersicht"), -36, 0);
    case "projekt-archiv":
      projektScroll.push(window.scrollY);
      S.projektArchiv = true; S.projektOffen = null; zeichneProjekte(); window.scrollTo(0, 0);
      return sanftZeigen($("#projekt-archiv"), 36, 0);
    case "projekt-abschliessen": return p && projektAbschliessen(p, true);
    case "projekt-aufnehmen": return p && projektAbschliessen(p, false);
    case "projekt-bearbeiten": return p && oeffneProjekt(p);
    case "projekt-termin": return p && oeffneTermin(null, { projekt_id: p.id });
    case "projekt-aufgabe": return p && oeffneAufgabe(null, { projekt_id: p.id });
    case "sortieren-umschalten":
      S.sortieren = !S.sortieren;
      zeichneAufgaben(); zeichneProjekte();
      if (S.sortieren) meldung("Mit den Pfeilen die Reihenfolge ändern.");
      return;
    case "nach-datum": return alleNachDatum();
  }
});

// ------------------------------------------------------------------
//  Bausteine für Karten
// ------------------------------------------------------------------
function zeitText(t) {
  if (t.bis_datum && t.bis_datum !== t.datum) {
    const von = t.start_zeit ? `ab ${uhr(t.start_zeit)} Uhr, ` : "";
    return `${von}bis ${langesDatum(t.bis_datum)}${t.end_zeit ? `, ${uhr(t.end_zeit)} Uhr` : ""}`;
  }
  if (!t.start_zeit) return "ganztägig";
  return t.end_zeit ? `${uhr(t.start_zeit)}–${uhr(t.end_zeit)} Uhr` : `${uhr(t.start_zeit)} Uhr`;
}

function relMarke(datum) {
  if (!datum) return "";
  const n = tageBis(datum);
  if (n === 0) return '<span class="marke">Heute</span>';
  if (n === 1) return '<span class="marke">Morgen</span>';
  return "";
}

const datumBlock = (d) => !d
  ? `<span class="datum-block datum-offen" title="Datum steht noch nicht fest"><span class="wt">Datum</span><span class="tg">?</span></span>`
  : `<span class="datum-block"><span class="wt">${esc(wochentag(d))}</span><span class="tg">${alsDatum(d).getDate()}</span></span>`;

function projektEtikett(projektId) {
  const p = projektVon(projektId);
  return p ? `<span class="etikett projekt-etikett" data-zum-projekt="${p.id}" role="link" tabindex="0" title="Zum Projekt „${esc(p.name)}“">${ico("ordner")}<span class="pillen-text">${esc(p.name)}</span></span>` : "";
}

// Projekt-Etiketten und -Links führen überall zum Projekt (vor allen anderen Klick-Reaktionen)
function zumProjekt(id) {
  if (!projektVon(id)) return;
  $$("dialog[open]").forEach((d) => d.close("abbrechen"));
  S.projektOffen = id;
  wechsleSeite("projekte");
  zeichneProjekte();
}
// Termin-Etiketten öffnen den Termin
document.addEventListener("click", (e) => {
  const link = e.target.closest("[data-zum-termin]");
  if (!link) return;
  e.preventDefault();
  e.stopPropagation();
  const t = terminVon(link.dataset.zumTermin);
  if (!t) return meldung("Diesen Termin gibt es nicht mehr.", true);
  $$("dialog[open]").forEach((d) => d.close("abbrechen"));
  oeffneTermin(t);
}, true);

// Etiketten lassen sich auch mit Enter oder Leertaste öffnen
document.addEventListener("keydown", (e) => {
  if ((e.key !== "Enter" && e.key !== " ") || !e.target.matches?.('[role="link"][data-zum-termin], [role="link"][data-zum-projekt]')) return;
  e.preventDefault();
  e.stopPropagation();
  e.target.click();
}, true);

document.addEventListener("click", (e) => {
  const link = e.target.closest("[data-zum-projekt]");
  if (!link) return;
  e.preventDefault();
  e.stopPropagation();
  zumProjekt(link.dataset.zumProjekt);
}, true);

// Externe Termine, die mit einem unserer Termine verknüpft sind
const verknuepfteVon = (id) =>
  S.termine.filter((x) => x.gehoert_zu === id).sort((a, b) => (a.datum + (a.start_zeit || "")).localeCompare(b.datum + (b.start_zeit || "")));
const istVerknuepft = (t) => !!(t.gehoert_zu && S.termine.some((x) => x.id === t.gehoert_zu));

// Externe Termine: klein und dunkelgrün – nur Datum, was und wer von uns hingeht
function externKarte(t) {
  const wer = nameVon(t.zustaendig);
  const mehrtaegig = t.bis_datum && t.bis_datum !== t.datum;
  const punkte = unterpunkteVon(t.id);
  const offen = punkte.filter((a) => a.status !== "erledigt").length;
  const rueck = rueckBloecke(t.id);
  const heuteDabei = t.datum <= heute() && (t.bis_datum || t.datum) >= heute();
  return `<button class="termin-extern${t.zustaendig ? " uebernommen" : ""}${heuteDabei ? " ist-heute" : ""}" data-termin="${t.id}">
    <span class="te-datum" ${mehrtaegig ? `title="bis ${esc(kurzesDatum(t.bis_datum))}"` : ""}><span class="wt">${esc(wochentag(t.datum))}</span><span class="tg">${alsDatum(t.datum).getDate()}${mehrtaegig ? "+" : ""}</span></span>
    <span class="te-text">
      <span class="te-titel">${esc(t.titel)}</span>
      ${wer || punkte.length || rueck.some(Boolean) ? `<span class="te-wer">${bloecke([
        wer ? `${ico("person")} ${esc(wer)}${t.zustaendig === S.userId ? " (ich)" : ""}` : "",
        ...rueck,
        punkte.length ? `${ico("haken")} ${punkte.length - offen} von ${punkte.length}` : "",
      ])}</span>` : ""}
    </span>${heuteDabei ? `<span class="marke te-marke">Heute</span>` : ""}
  </button>`;
}

// Rückmeldungen: wer ist dabei, wer kann nicht
function rueckVon(terminId) {
  const zeilen = (S.rueckmeldungen || []).filter((r) => r.termin_id === terminId);
  return {
    dabei: zeilen.filter((r) => r.dabei).map((r) => r.person),
    nicht: zeilen.filter((r) => !r.dabei).map((r) => r.person),
    meine: zeilen.find((r) => r.person === S.userId) || null,
  };
}
// Für die Karten: „✓ Anna, Nils · ✗ Mehmet“
function rueckBloecke(terminId) {
  const r = rueckVon(terminId);
  return [
    r.dabei.length ? `<span class="rz ja">${ico("check")}</span>\u00a0${esc(namenListe(r.dabei).join(", "))}` : "",
    r.nicht.length ? `<span class="rz nein">${ico("x")}</span>\u00a0${esc(namenListe(r.nicht).join(", "))}` : "",
  ];
}
// ------------------------------------------------------------------
//  Schichten (z. B. Infostand): Zeitblöcke mit festen Plätzen
// ------------------------------------------------------------------
const schichtenVon = (terminId) =>
  S.schichten.filter((x) => x.termin_id === terminId).sort((a, b) => a.start_zeit.localeCompare(b.start_zeit) || a.end_zeit.localeCompare(b.end_zeit));
// Einträge einer Schicht: Vorstandsmitglieder (person) oder Helfer ohne App (name)
const eintraegeVon = (schichtId) => S.schichtEintraege.filter((e) => e.schicht_id === schichtId);
const binDabei = (schichtId) => eintraegeVon(schichtId).some((e) => e.person === S.userId);
const eintragName = (e) => (e.person ? nameVon(e.person) + (e.person === S.userId ? " (ich)" : "") : e.name);
const schichtZeit = (x) => `${uhr(x.start_zeit)}–${uhr(x.end_zeit)}\u00a0Uhr`;
const kurzeZeit = (z) => (z || "").slice(0, 5).replace(/^0/, "").replace(/:00$/, "");

// Für die Karten: „👥 noch 3 Plätze frei · ich: 10–12 Uhr“
function schichtKartenText(terminId) {
  const liste = schichtenVon(terminId);
  if (!liste.length) return "";
  const frei = liste.reduce((n, x) => n + Math.max(0, x.plaetze - eintraegeVon(x.id).length), 0);
  const meine = liste.filter((x) => binDabei(x.id))
    .map((x) => `${kurzeZeit(x.start_zeit)}–${kurzeZeit(x.end_zeit)}`);
  return bloecke([
    frei ? `${ico("personen")} noch ${frei} ${frei === 1 ? "Platz" : "Plätze"} frei` : `${ico("personen")} alle Schichten besetzt`,
    meine.length ? `<span class="rz ja">${ico("check")}</span>\u00a0ich: ${esc(meine.join(", "))}\u00a0Uhr` : "",
  ]);
}

function zeichneSchichtenAnsicht(t) {
  const zeigen = !!t && terminModus === "ansicht" && !!t.mit_schichten;
  $("#t-schichten").hidden = !zeigen;
  if (!zeigen) return;
  const liste = schichtenVon(t.id);
  if (!liste.length) {
    $("#t-schichten-ansicht").innerHTML = `<li class="klein">Noch keine Schichten angelegt. Über „Bearbeiten“ hinzufügen.</li>`;
    return;
  }
  // Gerade getippte Namen („Ohne App“) beim Neuzeichnen behalten
  const getippt = $$("#t-schichten-ansicht [data-name-zeile]:not([hidden])").map((z) => {
    const f = $("input", z);
    return { id: z.dataset.nameZeile, wert: f.value, fokus: document.activeElement === f };
  });
  $("#t-schichten-ansicht").innerHTML = liste.map((x) => {
    const leute = eintraegeVon(x.id);
    const dabei = binDabei(x.id);
    const frei = x.plaetze - leute.length;
    const status = frei > 0 ? `noch ${frei} ${frei === 1 ? "Platz" : "Plätze"} frei` : "voll";
    const knopf = dabei
      ? `<button type="button" class="knopf gewaehlt" data-schicht="${x.id}" aria-pressed="true">${ico("check")} Ich bin dabei</button>`
      : frei > 0
        ? `<button type="button" class="knopf haupt" data-schicht="${x.id}" aria-pressed="false">Ich bin dabei</button>`
        : `<button type="button" class="knopf" disabled>Schicht ist voll</button>`;
    // Helfer ohne App lassen sich wieder entfernen (✕), Vorstandsmitglieder tragen sich selbst aus
    const namen = leute.length
      ? `<ul class="schicht-namen">${leute.map((e) => e.person
          ? `<li class="${e.person === S.userId ? "ich" : ""}">${esc(eintragName(e))}</li>`
          : `<li class="ohne-app">${esc(e.name)}<button type="button" class="name-weg" data-name-weg="${e.id}" aria-label="${esc(e.name)} austragen">${ico("x")}</button></li>`).join("")}</ul>`
      : `<p class="schicht-leer">Noch niemand eingetragen</p>`;
    const andererKnopf = frei > 0
      ? `<button type="button" class="knopf schicht-anderer-knopf" data-name-oeffnen="${x.id}" aria-expanded="false"
          aria-label="Jemanden ohne App eintragen" title="Jemanden ohne App eintragen">${ico("plus")} Ohne App</button>` : "";
    const andererZeile = frei > 0
      ? `<div class="zeile schicht-name-zeile" data-name-zeile="${x.id}" hidden>
          <input type="text" maxlength="60" autocomplete="off" enterkeyhint="done" placeholder="Name, z. B. Hans M." aria-label="Name der Person ohne App" data-name-feld="${x.id}">
          <button type="button" class="knopf" data-name-dazu="${x.id}">Eintragen</button>
        </div>` : "";
    return `<li class="schicht${frei <= 0 ? " voll" : ""}${dabei ? " meine" : ""}">
      <div class="schicht-kopf"><strong>${esc(schichtZeit(x))}</strong><span class="schicht-frei">${status}</span></div>
      ${namen}
      <div class="knopf-reihe schicht-knoepfe">${knopf}${andererKnopf}</div>
      ${andererZeile}
    </li>`;
  }).join("");
  for (const g of getippt) {
    const z = $(`#t-schichten-ansicht [data-name-zeile="${g.id}"]`);
    if (!z) continue;
    z.hidden = false;
    $(`[data-name-oeffnen="${g.id}"]`)?.setAttribute("aria-expanded", "true");
    $("input", z).value = g.wert;
    if (g.fokus) $("input", z).focus();
  }
}

function schichtFehler(error) {
  console.error(error);
  const voll = /voll/.test(error.message || "") || error.hint === "schicht_voll";
  meldung(voll ? "Diese Schicht ist inzwischen voll." : "Das hat nicht geklappt.", true);
  return voll;
}

async function schichtNeuZeichnen(t, nachladen = false) {
  if (nachladen) await neuLadenUndZeichnen();
  zeichneSchichtenAnsicht(terminVon(t.id) || t);
  zeichneAlles();
}

$("#t-schichten-ansicht").addEventListener("click", async (e) => {
  const t = bearbeiteterTermin;
  if (!t) return;
  // Eingabezeile für Helfer ohne App auf- und zuklappen
  const oeffnen = e.target.closest("[data-name-oeffnen]");
  if (oeffnen) {
    const zeile = $(`[data-name-zeile="${oeffnen.dataset.nameOeffnen}"]`);
    zeile.hidden = !zeile.hidden;
    oeffnen.setAttribute("aria-expanded", String(!zeile.hidden));
    if (!zeile.hidden) zeile.querySelector("input").focus();
    return;
  }
  // Helfer ohne App eintragen
  const dazu = e.target.closest("[data-name-dazu]");
  if (dazu) return nameEintragen(t, dazu.dataset.nameDazu);
  // Helfer ohne App austragen
  const weg = e.target.closest("[data-name-weg]");
  if (weg) {
    const eintrag = S.schichtEintraege.find((y) => y.id === weg.dataset.nameWeg);
    if (!eintrag || !confirm(`${eintrag.name} aus der Schicht austragen?`)) return;
    const alt = S.schichtEintraege;
    S.schichtEintraege = alt.filter((y) => y.id !== eintrag.id);
    const { error } = await sb.from("schicht_eintraege").delete().eq("id", eintrag.id);
    if (error) { S.schichtEintraege = alt; schichtFehler(error); } else meldung(`${eintrag.name} ausgetragen.`);
    return schichtNeuZeichnen(t);
  }
  // Sich selbst ein- oder austragen
  const b = e.target.closest("[data-schicht]");
  if (!b) return;
  const x = S.schichten.find((y) => y.id === b.dataset.schicht);
  if (!x) return;
  const dabei = binDabei(x.id);
  if (dabei && !confirm(`Aus der Schicht ${schichtZeit(x)} austragen?`)) return;
  b.disabled = true;
  const alt = S.schichtEintraege;
  let ergebnis;
  if (dabei) {
    S.schichtEintraege = alt.filter((y) => !(y.schicht_id === x.id && y.person === S.userId));
    ergebnis = await sb.from("schicht_eintraege").delete().eq("schicht_id", x.id).eq("person", S.userId);
  } else {
    const id = crypto.randomUUID();
    S.schichtEintraege = alt.concat([{ id, schicht_id: x.id, person: S.userId, name: null, created_at: new Date().toISOString() }]);
    ergebnis = await sb.from("schicht_eintraege").insert({ id, schicht_id: x.id, person: S.userId });
  }
  let voll = false;
  if (ergebnis.error) { S.schichtEintraege = alt; voll = schichtFehler(ergebnis.error); }
  else meldung(dabei ? "Ausgetragen." : `Eingetragen: ${schichtZeit(x)}.`);
  schichtNeuZeichnen(t, voll);
});

// Enter im Namensfeld trägt ein
$("#t-schichten-ansicht").addEventListener("keydown", (e) => {
  const feld = e.target.closest("[data-name-feld]");
  if (feld && e.key === "Enter") { e.preventDefault(); nameEintragen(bearbeiteterTermin, feld.dataset.nameFeld); }
});

async function nameEintragen(t, schichtId) {
  const feld = $(`[data-name-feld="${schichtId}"]`);
  const name = (feld?.value || "").trim().replace(/\s+/g, " ");
  if (!t || !name) { feld?.focus(); return meldung("Bitte einen Namen eingeben.", true); }
  const x = S.schichten.find((y) => y.id === schichtId);
  const id = crypto.randomUUID();
  const alt = S.schichtEintraege;
  feld.closest("[data-name-zeile]").hidden = true;
  S.schichtEintraege = alt.concat([{ id, schicht_id: schichtId, person: null, name, created_at: new Date().toISOString() }]);
  const { error } = await sb.from("schicht_eintraege").insert({ id, schicht_id: schichtId, person: null, name });
  let voll = false;
  if (error) { S.schichtEintraege = alt; voll = schichtFehler(error); }
  else meldung(`${name} eingetragen${x ? `: ${schichtZeit(x)}` : ""}.`);
  schichtNeuZeichnen(t, voll);
}

// Bearbeiten: Schichten als Entwurf, gespeichert wird mit dem Termin
let entwurfSchichten = [];
const minuten = (z) => { const [h, m] = (z || "0:0").split(":").map(Number); return h * 60 + m; };
const alsZeit = (n) => `${pad(Math.floor(Math.min(n, 1439) / 60))}:${pad(Math.min(n, 1439) % 60)}`;

function neueSchicht() {
  const letzte = entwurfSchichten[entwurfSchichten.length - 1];
  if (letzte) {
    const dauer = Math.max(30, minuten(letzte.end_zeit) - minuten(letzte.start_zeit));
    return { id: null, start_zeit: letzte.end_zeit, end_zeit: alsZeit(minuten(letzte.end_zeit) + dauer), plaetze: letzte.plaetze };
  }
  const start = $("#t-start").value || "10:00";
  const ende = $("#t-ende").value;
  const bis = ende && minuten(ende) > minuten(start) ? Math.min(minuten(ende), minuten(start) + 120) : minuten(start) + 120;
  return { id: null, start_zeit: start, end_zeit: alsZeit(bis), plaetze: 2 };
}

function zeichneSchichtenEdit() {
  const an = $("#t-mit-schichten").checked;
  $("#t-schichten-edit").hidden = !an;
  if (!an) return;
  const optionen = (n) => Array.from({ length: 10 }, (_, i) => i + 1).concat(n > 10 ? [n] : [])
    .map((k) => `<option value="${k}"${k === n ? " selected" : ""}>${k}</option>`).join("");
  $("#t-schichten-liste").innerHTML = entwurfSchichten.map((x, i) => `<div class="schicht-zeile" data-index="${i}">
      <input type="time" data-feld="start_zeit" value="${esc(uhr(x.start_zeit))}" aria-label="Schicht ${i + 1} von" required>
      <input type="time" data-feld="end_zeit" value="${esc(uhr(x.end_zeit))}" aria-label="Schicht ${i + 1} bis" required>
      <select data-feld="plaetze" aria-label="Plätze in Schicht ${i + 1}">${optionen(x.plaetze)}</select>
      <button type="button" class="schicht-weg" data-weg="${i}" aria-label="Schicht ${i + 1} entfernen">${ico("x")}</button>
    </div>`).join("");
}
$("#t-mit-schichten").addEventListener("change", () => {
  if ($("#t-mit-schichten").checked && !entwurfSchichten.length) entwurfSchichten.push(neueSchicht());
  zeichneSchichtenEdit();
});
$("#t-schicht-dazu").addEventListener("click", () => { entwurfSchichten.push(neueSchicht()); zeichneSchichtenEdit(); });
function schichtFeldGeaendert(e) {
  const zeile = e.target.closest("[data-index]");
  if (!zeile || !e.target.dataset.feld) return;
  const x = entwurfSchichten[Number(zeile.dataset.index)];
  x[e.target.dataset.feld] = e.target.dataset.feld === "plaetze" ? Number(e.target.value) : e.target.value;
}
$("#t-schichten-liste").addEventListener("input", schichtFeldGeaendert);
$("#t-schichten-liste").addEventListener("change", schichtFeldGeaendert);
$("#t-schichten-liste").addEventListener("click", (e) => {
  const b = e.target.closest("[data-weg]");
  if (!b) return;
  const x = entwurfSchichten[Number(b.dataset.weg)];
  const n = x.id ? eintraegeVon(x.id).length : 0;
  if (n && !confirm(`In dieser Schicht ${n === 1 ? "ist schon jemand" : `sind schon ${n} Personen`} eingetragen. Trotzdem entfernen?`)) return;
  entwurfSchichten.splice(Number(b.dataset.weg), 1);
  if (!entwurfSchichten.length) $("#t-mit-schichten").checked = false;
  zeichneSchichtenEdit();
});

// Prüft den Entwurf vor dem Speichern; gibt eine Fehlermeldung oder "" zurück
function schichtenPruefen(mitSchichten) {
  if (!mitSchichten) return "";
  for (const x of entwurfSchichten) {
    if (!x.start_zeit || !x.end_zeit) return "Bitte bei jeder Schicht Beginn und Ende eintragen.";
    if (minuten(x.end_zeit) <= minuten(x.start_zeit)) return `Die Schicht ${uhr(x.start_zeit)} Uhr endet vor ihrem Beginn.`;
  }
  return "";
}

// Speichert den Entwurf: Entferntes löschen, Geändertes ändern, Neues anlegen
async function schichtenSpeichern(terminId, bleiben) {
  const vorher = schichtenVon(terminId);
  const fehler = [];
  for (const x of vorher) {
    if (!bleiben.some((y) => y.id === x.id)) {
      const { error } = await sb.from("schichten").delete().eq("id", x.id);
      if (error) fehler.push(error);
    }
  }
  for (const y of bleiben) {
    const zeile = { start_zeit: y.start_zeit, end_zeit: y.end_zeit, plaetze: y.plaetze };
    if (y.id) {
      const x = vorher.find((v) => v.id === y.id);
      if (x && uhr(x.start_zeit) === uhr(y.start_zeit) && uhr(x.end_zeit) === uhr(y.end_zeit) && x.plaetze === y.plaetze) continue;
      const { error } = await sb.from("schichten").update(zeile).eq("id", y.id);
      if (error) fehler.push(error);
    } else {
      const { error } = await sb.from("schichten").insert({ ...zeile, termin_id: terminId });
      if (error) fehler.push(error);
    }
  }
  if (fehler.length) console.error(fehler);
  return !fehler.length;
}

const namenListe = (ids) => ids.map((id) => nameVon(id) + (id === S.userId ? " (ich)" : "")).sort((x, y) => x.localeCompare(y, "de"));

function terminKarte(t, { mitMarke = true, mitProjekt = true } = {}) {
  if (t.extern) return externKarte(t);
  const rueckText = t.mit_schichten ? schichtKartenText(t.id) : bloecke(rueckBloecke(t.id));
  const h = heute();
  const laeuft = !!t.datum && t.datum <= h && (t.bis_datum || t.datum) >= h;
  const punkte = unterpunkteVon(t.id);
  const fertig = punkte.filter((a) => a.status === "erledigt").length;
  const etiketten = [
    mitProjekt ? projektEtikett(t.projekt_id) : "",
  ].join("");
  const allesErledigt = punkte.length > 0 && fertig === punkte.length;
  // Rahmen: alles erledigt = Hellgrün; heute oder vorbei mit offenen Aufgaben = Limette; ohne Aufgaben keiner
  const offen = punkte.length > 0 && !allesErledigt && (laeuft || (t.bis_datum || t.datum) < h);
  const rahmen = allesErledigt ? " alles-erledigt" : offen ? " offen" : "";
  // Zustand: heute = Limette. Vorbei mit offenen Aufgaben: Magenta nur, wenn eine davon überfällig ist
  // (oder keine eigene Frist hat – dann galt der Termin als Frist); heute fällig = Limette.
  let zustand = "";
  if (laeuft) zustand = " ist-heute";
  else if (t.datum && (t.bis_datum || t.datum) < h && punkte.length && !allesErledigt) {
    const offeneP = punkte.filter((a) => a.status !== "erledigt");
    if (offeneP.some((a) => fristZustand(a) === "ist-ueberfaellig" || (!a.faellig && a.frist_abstand == null))) zustand = " ist-ueberfaellig";
    else if (offeneP.some((a) => fristZustand(a) === "ist-heute")) zustand = " ist-heute";
  }
  return `<div class="karte-zeile"><button class="termin${punkte.length ? " mit-balken" : ""}${rahmen}${zustand}" data-termin="${t.id}" data-balken="t-${t.id}">${datumBlock(t.datum)}
    <span class="termin-text">
      <strong>${esc(t.titel)}</strong>${mitMarke && relMarke(t.datum) ? `<span class="zeile-block marke-zeile">${relMarke(t.datum)}</span>` : ""}
      <span class="zeit zeile-block">${esc(zeitText(t))}</span>
      ${t.ort ? `<span class="ort zeile-block">${ico("ort")} ${esc(t.ort)}</span>` : ""}
      ${rueckText ? `<span class="rueck zeile-block" title="Rückmeldungen">${rueckText}</span>` : ""}
      ${t.beschreibung ? `<span class="notiz zeile-block">${esc(t.beschreibung.length > 140 ? t.beschreibung.slice(0, 140) + " …" : t.beschreibung)}</span>` : ""}
      ${notizenVon(t.id).length ? `<span class="notiz-zahl zeile-block">${ico("notiz")} ${notizenVon(t.id).length === 1 ? "1 Notiz" : `${notizenVon(t.id).length} Notizen`}</span>` : ""}
      ${etiketten ? `<span class="etiketten">${etiketten}</span>` : ""}
    </span>${punkte.length ? fortschritt(fertig, punkte.length) : ""}</button></div>`;
}

// Frist relativ zum Termin (solange der Termin noch kein Datum hat)
function abstandText(n, zeit) {
  const z = zeit ? `, ${uhr(zeit)}\u00a0Uhr` : "";
  if (n === 0) return `am Tag des Termins${z}`;
  const t = Math.abs(n) === 1 ? "1 Tag" : `${Math.abs(n)} Tage`;
  return `${t} ${n < 0 ? "vor" : "nach"} dem Termin${z}`;
}

// Zustand einer Frist für die Hinterlegung: heute fällig (Limette) oder überfällig (Magenta)
function fristZustand(a) {
  if (!a.faellig || a.status === "erledigt") return "";
  const n = tageBis(a.faellig);
  if (n < 0) return "ist-ueberfaellig";
  if (n > 0) return "";
  const jetzt = new Date();
  const vorbei = a.faellig_zeit && a.faellig_zeit.slice(0, 5) < `${pad(jetzt.getHours())}:${pad(jetzt.getMinutes())}`;
  return vorbei ? "ist-ueberfaellig" : "ist-heute";
}

function fristText(a) {
  if (!a.faellig) return a.frist_abstand != null && a.status !== "erledigt" ? `${ico("kalender")} ${esc(abstandText(a.frist_abstand, a.frist_zeit))}` : "";
  const zeit = a.faellig_zeit ? `${uhr(a.faellig_zeit)}\u00a0Uhr` : "";
  if (a.status === "erledigt") return `${ico("kalender")} war bis ${esc(langesDatum(a.faellig))}${zeit ? ", " + zeit : ""}`;
  const n = tageBis(a.faellig);
  const jetzt = new Date();
  const vorbei = n === 0 && zeit && a.faellig_zeit.slice(0, 5) < `${pad(jetzt.getHours())}:${pad(jetzt.getMinutes())}`;
  if (n < 0) return `<span class="ueberfaellig">${ico("warnung")} überfällig seit ${-n === 1 ? "gestern" : `${-n} Tagen`}</span>`;
  if (vorbei) return `<span class="ueberfaellig">${ico("warnung")} überfällig seit ${zeit}</span>`;
  if (n === 0) return `${ico("kalender")}\u00a0<span class="bald">heute ${zeit ? "bis " + zeit : "fällig"}</span>`;
  if (n === 1) return `${ico("kalender")}\u00a0<span class="bald morgen">morgen ${zeit ? "bis " + zeit : "fällig"}</span>`;
  return `${ico("kalender")} bis ${esc(langesDatum(a.faellig))}${zeit ? ", " + zeit : ""}`;
}

// Zuständig: Vorstandsmitglied oder externe Person (Freitext)
const werVon = (a) =>
  a.zustaendig ? nameVon(a.zustaendig) : a.zustaendig_extern ? `${a.zustaendig_extern} (extern)` : "";
const istVergeben = (a) => !!(a.zustaendig || a.zustaendig_extern);

function aufgabeHtml(a, { mitProjekt = true, liste = null } = {}) {
  const wer = werVon(a);
  const istMeine = a.zustaendig === S.userId;
  const sortierbar = S.sortieren && liste && a.status !== "erledigt";
  let knoepfe = "";
  if (sortierbar) {
    const ids = gleicherStand(S.listen[liste] || [], a);
    const i = ids.indexOf(a.id);
    knoepfe = `<button class="knopf klein pfeil" data-tun="hoch" aria-label="Nach oben" ${i <= 0 ? "disabled" : ""}>${ico("hoch")} Hoch</button>
               <button class="knopf klein pfeil" data-tun="runter" aria-label="Nach unten" ${i === ids.length - 1 ? "disabled" : ""}>${ico("runter")} Runter</button>`;
  } else if (a.status === "offen") {
    knoepfe = !istVergeben(a)
      ? `<button class="knopf klein" data-tun="nehmen">${ico("nehmen")} Mach ich</button>`
      : `<button class="knopf klein" data-tun="anfangen">${ico("start")} Anfangen</button>`;
    knoepfe += `<button class="knopf klein haupt" data-tun="erledigt">${ico("check")} Erledigt</button>`;
  } else if (a.status === "in_arbeit") {
    knoepfe = `<button class="knopf klein" data-tun="zurueck">${ico("rueck")} Zurück</button>
               <button class="knopf klein haupt" data-tun="erledigt">${ico("check")} Erledigt</button>`;
  } else {
    knoepfe = `<button class="knopf klein" data-tun="oeffnen">${ico("wieder")} Wieder öffnen</button>`;
  }
  const frist = fristText(a);
  const t = terminVon(a.termin_id);
  const etiketten = [
    t ? `<span class="etikett termin-etikett" data-zum-termin="${t.id}" role="link" tabindex="0" title="Zum Termin „${esc(t.titel)}“">${ico("kalender")}<span class="pillen-text">${esc(t.titel)}</span><span class="pillen-datum">· ${esc(kurzesDatum(t.datum))}</span></span>` : "",
    mitProjekt ? projektEtikett(projektIdVonAufgabe(a)) : "",
  ].join("");
  return `<article class="aufgabe${a.status === "erledigt" ? " ist-erledigt" : ""} ${fristZustand(a)}" data-id="${a.id}"${liste ? ` data-liste="${liste}"` : ""}>
    <div class="aufgabe-kopf">
      <div class="aufgabe-text">
        <button class="titel-knopf" data-tun="bearbeiten"><span class="status-ring ist-${a.status}" aria-hidden="true"></span>${esc(a.titel)}</button>
        ${wer || frist ? `<div class="meta">${bloecke([wer ? `${ico("person")} ${esc(istMeine ? `${wer} (ich)` : wer)}` : "", frist])}</div>` : ""}
      </div>
    </div>
    ${etiketten ? `<div class="etiketten">${etiketten}</div>` : ""}
    <div class="knoepfe">${knoepfe}</div>
  </article>`;
}

const nachFrist = (x, y) =>
  (x.faellig || "9999") < (y.faellig || "9999") ? -1 :
  (x.faellig || "9999") > (y.faellig || "9999") ? 1 :
  x.created_at < y.created_at ? -1 : 1;

// ------------------------------------------------------------------
//  Termine
// ------------------------------------------------------------------
// Fristen von Aufgaben ohne Termin: klein wie externe Termine
function fristKarte(a) {
  const wer = werVon(a);
  const meta = bloecke([
    a.faellig_zeit ? `bis ${uhr(a.faellig_zeit)}\u00a0Uhr` : "",
    wer ? `${ico("person")} ${esc(wer)}${a.zustaendig === S.userId ? " (ich)" : ""}` : "",
  ]);
  return `<button class="termin-extern termin-frist ${fristZustand(a)}" data-aufgabe="${a.id}">
    <span class="te-datum"><span class="wt">${esc(wochentag(a.faellig))}</span><span class="tg">${alsDatum(a.faellig).getDate()}</span></span>
    <span class="te-text">
      <span class="te-titel">Frist: ${esc(a.titel)}</span>
      ${meta ? `<span class="te-wer">${meta}</span>` : ""}
    </span></button>`;
}

function zeichneTermine() {
  const h = heute();
  const kommend = S.zeitraum === "kommend";
  const eintraege = S.termine
    .filter((t) => !istVerknuepft(t))
    .filter((t) => (kommend ? (t.bis_datum || t.datum) >= h : (t.bis_datum || t.datum) < h))
    .map((t) => ({ art: "termin", datum: t.datum, sort: t.datum + (t.start_zeit || "00:00"), t }));

  if (kommend) {
    // Fristen von Aufgaben (ohne Unterpunkte – die stehen beim Termin)
    eintraege.push(
      ...S.aufgaben
        .filter((a) => a.faellig && a.status !== "erledigt" && a.faellig >= h && !a.termin_id)
        .map((a) => ({ art: "frist", datum: a.faellig, sort: a.faellig + (a.faellig_zeit ? a.faellig_zeit.slice(0, 5) : "23:59"), a })),
    );
  }
  eintraege.sort((x, y) => (x.sort < y.sort ? -1 : x.sort > y.sort ? 1 : 0));
  if (!kommend) eintraege.reverse();

  // Vorbei, aber noch offene Aufgaben: bleiben oben auf der Startseite stehen
  const nichtAbgeschlossen = kommend
    ? S.termine
        .filter((t) => !istVerknuepft(t) && !t.extern && (t.bis_datum || t.datum) < h)
        .filter((t) => unterpunkteVon(t.id).some((a) => a.status !== "erledigt"))
        .map((t) => ({ sort: t.datum + (t.start_zeit || ""), html: () => terminKarte(t, { mitMarke: false }) }))
        // Überfällige Aufgaben ohne Termin stehen dazwischen, nach Datum
        .concat(S.aufgaben
          .filter((a) => a.faellig && a.status !== "erledigt" && a.faellig < h && !a.termin_id)
          .map((a) => ({ sort: a.faellig + (a.faellig_zeit || "23:59"), html: () => fristKarte(a) })))
        .sort((x, y) => (x.sort < y.sort ? -1 : 1))
    : [];

  const ziel = $("#termin-liste");
  if (!eintraege.length && !nichtAbgeschlossen.length) {
    ziel.innerHTML = `<p class="leer">${kommend ? "Keine kommenden Termine." : "Noch keine vergangenen Termine."}</p>`;
    return;
  }

  let html = "";
  if (nichtAbgeschlossen.length) {
    html += `<h2 class="monat">Nicht abgeschlossen</h2>`;
    html += nichtAbgeschlossen.map((x) => x.html()).join("");
  }
  let monat = "";
  for (const e of eintraege) {
    const m = fmtMonat.format(alsDatum(e.datum));
    if (m !== monat) { html += `<h2 class="monat">${esc(m)}</h2>`; monat = m; }
    if (e.art === "termin") {
      html += terminKarte(e.t, { mitMarke: kommend });
    } else {
      html += fristKarte(e.a);
    }
  }
  ziel.innerHTML = html;
}

// --- Termin-Dialog ---
const dT = $("#dialog-termin");
let bearbeiteterTermin = null;
let entwurfPunkte = []; // Unterpunkte eines noch nicht gespeicherten Termins
let punkteSortieren = false;

function projektOptionen(select, gewaehlt) {
  const liste = S.projekte.filter((p) => !p.abgeschlossen || p.id === gewaehlt).sort(nachText("name"));
  const mitNeu = select.id === "t-projekt" || select.id === "a-projekt";
  select.innerHTML =
    `<option value="">— kein Projekt —</option>` +
    liste.map((p) => `<option value="${p.id}">${esc(p.name)}${p.abgeschlossen ? " (abgeschlossen)" : p.in_planung ? " (in Planung)" : ""}</option>`).join("") +
    (mitNeu ? `<option value="__neu">Neues Projekt erstellen …</option>` : "");
  select.value = gewaehlt || "";
  select.dataset.vorher = select.value;
}

// Ohne eigenen Titel heißt ein Projekt-Termin wie das Projekt
function titelVorgabeAktualisieren() {
  const p = projektVon($("#t-projekt").value);
  const feld = $("#t-titel");
  feld.required = !p;
  feld.placeholder = p ? p.name : "z. B. Vorstandssitzung";
  const hinweis = $("#t-titel-hinweis");
  hinweis.hidden = !p || feld.value.trim() !== "";
  hinweis.textContent = p ? `Leer lassen, dann heißt der Termin „${p.name}“.` : "";
}
$("#t-projekt").addEventListener("change", titelVorgabeAktualisieren);
$("#t-titel").addEventListener("input", titelVorgabeAktualisieren);

function ganztagsUmschalten() {
  const ganz = $("#t-ganztags").checked;
  $(".zeiten").hidden = ganz;
  if (ganz) { $("#t-start").value = ""; $("#t-ende").value = ""; }
}
$("#t-ganztags").addEventListener("change", ganztagsUmschalten);

// „Datum steht noch nicht fest“: Termin in Planung, nur im Projekt sichtbar
function ohneDatumUmschalten() {
  const ohne = $("#t-ohne-datum").checked && !$("#t-extern").checked;
  $("#t-datum").required = !ohne;
  $("#t-datum").hidden = ohne;
  $('label[for="t-datum"]').hidden = ohne;
  $("#t-zeit-felder").hidden = ohne;
  $("#t-ohne-datum-hinweis").hidden = !ohne;
}
$("#t-ohne-datum").addEventListener("change", ohneDatumUmschalten);

$("#t-start").addEventListener("change", () => {
  const s = $("#t-start").value;
  if (s && !$("#t-ende").value) {
    const [hh, mm] = s.split(":").map(Number);
    if (hh + 2 < 24) $("#t-ende").value = `${pad(hh + 2)}:${pad(mm)}`;
  }
});

// Bestehende Termine öffnen in der schlanken Ansicht (Infos + Aufgaben),
// „Termin bearbeiten“ zeigt die Felder. Neue Termine starten im Bearbeiten.
let terminModus = "ansicht";

function oeffneTermin(t = null, vorgabe = {}, modus = t ? "ansicht" : "bearbeiten") {
  offeneEingabenSichern();               // noch Getipptes im bisher offenen Termin nicht verlieren
  bearbeiteterTermin = t;
  entwurfPunkte = [];
  entwurfNotizen = [];
  notizInBearbeitung = null;
  $("#t-neue-notiz").value = "";
  punkteSortieren = false;
  terminModus = modus;
  $("#t-extern").checked = !!t?.extern;
  personenOptionen($("#t-wer"), t?.zustaendig);
  eigeneTerminOptionen(t);
  externUmschalten();
  zeichneVerknuepfte(t);
  entwurfSchichten = t ? schichtenVon(t.id).map((x) => ({ ...x, start_zeit: uhr(x.start_zeit), end_zeit: uhr(x.end_zeit) })) : [];
  $("#t-mit-schichten").checked = !!t?.mit_schichten;
  zeichneSchichtenEdit();
  zeichneRueckmeldung(t);
  $("#t-titel").value = t?.titel || "";
  $("#t-datum").value = t?.datum || heute();
  $("#t-ohne-datum").checked = !!t && !t.datum;
  $("#t-ganztags").checked = t ? !t.start_zeit : false;
  $("#t-start").value = uhr(t?.start_zeit);
  $("#t-ende").value = uhr(t?.end_zeit);
  $("#t-bis").value = t?.bis_datum || "";
  $("#t-mehrtaegig").open = !!t?.bis_datum;
  $("#t-ort").value = t?.ort || "";
  $("#t-notiz").value = t?.beschreibung || "";
  projektOptionen($("#t-projekt"), t ? t.projekt_id : vorgabe.projekt_id);
  titelVorgabeAktualisieren();
  $("#t-neuer-punkt").value = "";
  ganztagsUmschalten();
  ohneDatumUmschalten();
  zeichneUnterpunkte();
  setzeTerminModus(modus);
  dT.returnValue = "";
  dT._stand = null;
  if (modus === "bearbeiten") standMerken(dT);
  if (!dT.open) dT.showModal();
  else dT.scrollTop = 0;
  if (!t && !istTouch()) $("#t-titel").focus();
}

function terminKopfZeichnen(t) {
  $("#termin-ueberschrift").innerHTML = `${esc(t.titel)} ${relMarke(t.datum)}`;
  $("#t-info").innerHTML = t.quelle ? terminInfo(t, true) : terminUebersicht(t);
}

function setzeTerminModus(modus) {
  terminModus = modus;
  const t = bearbeiteterTermin;
  const ansicht = modus === "ansicht" && !!t;
  const importiert = !!t?.quelle;
  // In der Ansicht steht der Name des Termins oben, direkt darunter Datum und Ort
  if (ansicht) terminKopfZeichnen(t);
  else $("#termin-ueberschrift").textContent = importiert ? "Kreistermin ergänzen" : t ? "Termin bearbeiten" : "Neuer Termin";
  dT.classList.toggle("ansicht", ansicht);
  $("#t-info").hidden = !(ansicht || importiert);
  if (importiert && !ansicht) $("#t-info").innerHTML = terminInfo(t, false);
  $("#t-felder").hidden = ansicht || importiert;
  $("#t-projekt-bereich").hidden = ansicht;
  // Aufgaben: in der Ansicht direkt unter den Infos, beim Anlegen unten; beim Bearbeiten ausgeblendet
  // Reihenfolge in der Ansicht: Notizen, Aufgaben, Schichten
  const aufgaben = $("#t-aufgaben");
  const anker = ansicht ? $("#t-schichten") : $("#t-aufgaben-platz");
  anker.before($("#t-notizen"));
  anker.before(aufgaben);
  aufgaben.hidden = !!t && !ansicht;
  $("#t-notizen").hidden = aufgaben.hidden;
  zeichneNotizen();
  $("#t-bearbeiten").hidden = !ansicht;
  $("#t-duplizieren").hidden = !ansicht;
  $("#t-knoepfe").hidden = ansicht;
  $("#t-loeschen").hidden = ansicht || !t || importiert;
  zeichneRueckmeldung(t);
  externUmschalten();
}

$("#t-duplizieren").addEventListener("click", () => {
  const t = bearbeiteterTermin;
  dT.close("abbrechen");
  oeffneTerminDuplizieren(t);
});
$("#t-bearbeiten").addEventListener("click", () => {
  offeneEingabenSichern();
  setzeTerminModus("bearbeiten");
  standMerken(dT);
  dT.scrollTop = 0;
});
$("#t-abbrechen").addEventListener("click", () => {
  // Beim Bearbeiten: zurück zur Ansicht (Änderungen verwerfen); beim Anlegen: schließen
  if (bearbeiteterTermin) oeffneTermin(terminVon(bearbeiteterTermin.id) || bearbeiteterTermin);
  else dT.close("abbrechen");
});

// Kopf der Ansicht: das, was auch auf der Karte steht
function terminUebersicht(t) {
  const datum = t.bis_datum && t.bis_datum !== t.datum ? `${langesDatum(t.datum)} bis ${langesDatum(t.bis_datum)}` : langesDatum(t.datum);
  const zeit = t.start_zeit ? (t.end_zeit ? `${uhr(t.start_zeit)}–${uhr(t.end_zeit)}\u00a0Uhr` : `${uhr(t.start_zeit)}\u00a0Uhr`) : "";
  const wer = t.extern ? nameVon(t.zustaendig) : "";
  return `${t.extern ? `<p class="ti-art">Externer Termin</p>` : ""}
    <p class="ti-zeile">${bloecke([`${ico("kalender")} ${esc(datum)}`, zeit])}</p>
    ${t.ort ? `<p class="ti-zeile">${ico("ort")} ${esc(t.ort)}</p>` : ""}
    ${wer ? `<p class="ti-zeile">${ico("person")} übernimmt: ${esc(wer)}</p>` : ""}
    ${t.beschreibung ? `<p class="ti-text">${esc(t.beschreibung)}</p>` : ""}
    ${projektLink(t.projekt_id)}`;
}
function projektLink(id) {
  const p = projektVon(id);
  return p ? `<button type="button" class="projekt-link" data-zum-projekt="${p.id}">${ico("ordner")}<span class="pillen-text">${esc(p.name)}</span><span class="pillen-pfeil" aria-hidden="true">›</span></button>` : "";
}

function zeichneRueckmeldung(t) {
  // Termine mit Schichten: dort trägt man sich direkt in eine Schicht ein
  zeichneSchichtenAnsicht(t);
  $("#t-rueck").hidden = !t || terminModus !== "ansicht" || !!t.mit_schichten;
  if (!t) return;
  const r = rueckVon(t.id);
  $$("[data-rueck]").forEach((b) => {
    const an = !!r.meine && r.meine.dabei === (b.dataset.rueck === "ja");
    b.classList.toggle("gewaehlt", an);
    b.setAttribute("aria-pressed", an ? "true" : "false");
  });
  const zeile = (zeichen, wort, ids) => ids.length
    ? `<p><span class="rueck-zeichen ${zeichen === "✓" ? "ja" : "nein"}">${ico(zeichen === "✓" ? "check" : "x")}</span> <strong>${wort}:</strong> ${esc(namenListe(ids).join(", "))}</p>` : "";
  $("#t-rueck-liste").innerHTML =
    zeile("✓", "Dabei", r.dabei) + zeile("✗", "Kann nicht", r.nicht);
}

$("#t-rueck").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-rueck]");
  const t = bearbeiteterTermin;
  if (!b || !t) return;
  const dabei = b.dataset.rueck === "ja";
  const meine = rueckVon(t.id).meine;
  const alt = S.rueckmeldungen;
  // Sofort anzeigen, dann speichern
  S.rueckmeldungen = alt.filter((r) => !(r.termin_id === t.id && r.person === S.userId));
  let ergebnis;
  if (meine && meine.dabei === dabei) {
    ergebnis = await sb.from("rueckmeldungen").delete().eq("termin_id", t.id).eq("person", S.userId);
  } else {
    S.rueckmeldungen.push({ termin_id: t.id, person: S.userId, dabei });
    ergebnis = await sb.from("rueckmeldungen").upsert({ termin_id: t.id, person: S.userId, dabei }, { onConflict: "termin_id,person" });
  }
  if (ergebnis.error) {
    console.error(ergebnis.error);
    S.rueckmeldungen = alt;
    meldung("Die Rückmeldung hat nicht geklappt.", true);
  }
  zeichneRueckmeldung(t);
  zeichneAlles();
});

function externUmschalten() {
  const ansicht = terminModus === "ansicht" && !!bearbeiteterTermin;
  $("#t-wer-bereich").hidden = ansicht || !$("#t-extern").checked;
  $("#t-schichten-schalter").hidden = $("#t-extern").checked;
  $("#t-ohne-datum-zeile").hidden = $("#t-extern").checked;
  ohneDatumUmschalten();
  $("#t-uebernehmen").hidden = !(ansicht && bearbeiteterTermin?.extern && !istVerknuepft(bearbeiteterTermin));
  // Ein Termin, der selbst externe Termine sammelt, wird nicht seinerseits verknüpft
  $("#t-verknuepft").hidden = !ansicht || $("#t-extern").checked || !verknuepfteVon(bearbeiteterTermin.id).length;
}

// Auswahl „Gehört zu unserem Termin“: Termine am selben Tag zuerst, dann nach Abstand
function eigeneTerminOptionen(t) {
  const bezug = t?.datum || $("#t-datum").value || heute();
  const grenze = isoTag(new Date(Date.now() - 30 * 86400000));
  const abstand = (x) => Math.abs(alsDatum(x.datum) - alsDatum(bezug));
  const liste = S.termine
    .filter((x) => !x.extern && x.datum && x.id !== t?.id && ((x.bis_datum || x.datum) >= grenze || x.id === t?.gehoert_zu))
    .sort((a, b) => abstand(a) - abstand(b) || a.datum.localeCompare(b.datum));
  $("#t-gehoert").innerHTML =
    `<option value="">— nicht verknüpft —</option>` +
    liste.map((x) => `<option value="${x.id}">${x.datum === bezug ? "★ " : ""}${esc(kurzesDatum(x.datum))} – ${esc(x.titel)}</option>`).join("");
  $("#t-gehoert").value = t?.gehoert_zu || "";
}

function zeichneVerknuepfte(t) {
  const liste = t ? verknuepfteVon(t.id) : [];
  $("#t-verknuepft-liste").innerHTML = liste
    .map((x) => `<div class="verknuepft-zeile">${externKarte(x).replace("data-termin=", 'type="button" data-verknuepft-oeffnen=')}
      <button type="button" class="punkt-weg" data-verknuepfung-loesen="${x.id}" aria-label="Verknüpfung mit „${esc(x.titel)}“ lösen" title="Verknüpfung lösen">${ico("x")}</button></div>`)
    .join("");
  externUmschalten();
}

// Aus einem externen Termin einen eigenen machen: Daten übernehmen, extern damit verknüpfen
$("#t-uebernehmen").addEventListener("click", async () => {
  const x = bearbeiteterTermin;
  if (!x) return;
  const notiz = [x.beschreibung, x.link ? `Mehr dazu: ${x.link}` : ""].filter(Boolean).join("\n\n");
  const { data, error } = await sb.from("termine").insert({
    titel: x.titel, datum: x.datum, bis_datum: x.bis_datum, start_zeit: x.start_zeit, end_zeit: x.end_zeit,
    ort: x.ort, beschreibung: notiz || null, projekt_id: $("#t-projekt").value || x.projekt_id || null,
  }).select("id").single();
  if (error) { console.error(error); return meldung("Das hat nicht geklappt.", true); }
  const { error: e2 } = await sb.from("termine")
    .update({ gehoert_zu: data.id, zustaendig: $("#t-wer").value || null })
    .eq("id", x.id);
  if (e2) meldung("Eigener Termin angelegt, aber die Verknüpfung hat nicht geklappt.", true);
  dT.close("abbrechen");
  await neuLadenUndZeichnen();
  const neu = terminVon(data.id);
  if (neu) { oeffneTermin(neu, {}, "bearbeiten"); meldung("Eigener Termin angelegt und verknüpft – jetzt anpassen und speichern."); }
});

$("#t-verknuepft-liste").addEventListener("click", async (e) => {
  const oeffnen = e.target.closest("[data-verknuepft-oeffnen]");
  const loesen = e.target.closest("[data-verknuepfung-loesen]");
  if (oeffnen) {
    const x = terminVon(oeffnen.dataset.verknuepftOeffnen);
    dT.close("abbrechen");
    if (x) setTimeout(() => oeffneTermin(x), 50);
  } else if (loesen) {
    const id = loesen.dataset.verknuepfungLoesen;
    const { error } = await sb.from("termine").update({ gehoert_zu: null }).eq("id", id);
    if (error) return meldung("Das hat nicht geklappt.", true);
    const x = terminVon(id);
    if (x) x.gehoert_zu = null;
    zeichneVerknuepfte(bearbeiteterTermin);
    meldung("Verknüpfung gelöst – der Termin steht wieder in der Übersicht.");
  }
});
$("#t-extern").addEventListener("change", externUmschalten);

// Ansicht für Termine von der Website: alles zum Lesen, dazu der Link
function terminInfo(t, ansicht = false) {
  const datum = t.bis_datum && t.bis_datum !== t.datum ? `${langesDatum(t.datum)} bis ${langesDatum(t.bis_datum)}` : langesDatum(t.datum);
  const zeit = t.start_zeit ? (t.end_zeit ? `${uhr(t.start_zeit)}–${uhr(t.end_zeit)}\u00a0Uhr` : `${uhr(t.start_zeit)}\u00a0Uhr`) : "";
  return `${ansicht ? `<p class="ti-art">Termin vom Kreisverband</p>` : `<h3 class="ti-titel">${esc(t.titel)}</h3>`}
    <p class="ti-zeile">${bloecke([`${ico("kalender")} ${esc(datum)}`, zeit])}</p>
    ${t.ort ? `<p class="ti-zeile">${ico("ort")} ${esc(t.ort)}</p>` : ""}
    ${t.beschreibung ? `<p class="ti-text">${esc(t.beschreibung)}</p>` : ""}
    ${t.zustaendig ? `<p class="ti-zeile">${ico("person")} übernimmt: ${esc(nameVon(t.zustaendig))}</p>` : ""}
    ${ansicht ? projektLink(t.projekt_id) : ""}
    ${t.link ? `<a class="knopf klein ti-link" href="${esc(t.link)}" target="_blank" rel="noopener">Auf der Website ansehen ${ico("extern")}</a>` : ""}
    <p class="klein ti-hinweis">Kommt automatisch von der Website des Kreisverbands und wird stündlich aktualisiert.${ansicht ? "" : " Hier haltet ihr fest, wer hingeht und wozu er gehört."}</p>`;
}

// ------------------------------------------------------------------
//  Notizen zum Termin: einzelne Einträge mit Verfasser und Zeitpunkt
// ------------------------------------------------------------------
let entwurfNotizen = [];        // Notizen eines noch nicht gespeicherten Termins
let notizInBearbeitung = null;  // id der Notiz, die gerade bearbeitet wird
const notizenVon = (terminId) => (S.notizen || []).filter((n) => n.termin_id === terminId);
const fmtNotizZeit = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const notizZeit = (z) => { const d = new Date(z); return Number.isNaN(d.getTime()) ? "gerade eben" : esc(fmtNotizZeit.format(d)); };
const darfNotiz = (n) => n.von === S.userId || !!S.ich?.admin;

function zeichneNotizen() {
  const liste = $("#t-notiz-liste");
  if (!bearbeiteterTermin) {
    liste.innerHTML = entwurfNotizen
      .map((text, i) => `<li class="notiz-eintrag"><p class="notiz-text">${esc(text)}</p>
        <div class="notiz-knoepfe"><button type="button" class="punkt-weg" data-notiz-entwurf-weg="${i}" aria-label="Entfernen">${ico("x")}</button></div></li>`)
      .join("");
    return;
  }
  const notizen = notizenVon(bearbeiteterTermin.id);
  liste.innerHTML = notizen.map((n) => {
    const meta = `${esc(nameVon(n.von) || "Jemand")} · ${notizZeit(n.created_at)}${n.updated_at ? " · bearbeitet" : ""}`;
    if (n.id === notizInBearbeitung) {
      return `<li class="notiz-eintrag bearbeiten">
        <textarea class="notiz-feld" data-notiz-feld="${n.id}" rows="3" aria-label="Notiz bearbeiten">${esc(n.text)}</textarea>
        <div class="knopf-reihe"><button type="button" class="knopf klein" data-notiz-abbrechen>Abbrechen</button>
        <button type="button" class="knopf klein haupt" data-notiz-speichern="${n.id}">Speichern</button></div></li>`;
    }
    const knoepfe = darfNotiz(n)
      ? `<div class="notiz-knoepfe"><button type="button" class="punkt-pfeil" data-notiz-bearbeiten="${n.id}" aria-label="Notiz bearbeiten" title="Bearbeiten">${ico("stift")}</button>
         <button type="button" class="punkt-weg" data-notiz-weg="${n.id}" aria-label="Notiz löschen" title="Löschen">${ico("x")}</button></div>`
      : "";
    return `<li class="notiz-eintrag"><div class="notiz-inhalt"><p class="notiz-text">${esc(n.text)}</p><span class="notiz-meta">${meta}</span></div>${knoepfe}</li>`;
  }).join("");
}

// Kleines sofort löschen, mit „Rückgängig“ statt Nachfrage. Zurückholen legt den Eintrag gleich wieder an.
async function loeschenMitRueckgaengig(tabelle, zeile, text) {
  const { error } = await sb.from(tabelle).delete().eq("id", zeile.id);
  if (error) { console.error(error); meldung("Löschen hat nicht geklappt.", true); return false; }
  await neuLadenUndZeichnen();
  meldung(text, false, { text: "Rückgängig", tun: async () => {
    const { updated_at, ...rest } = zeile;
    const { error: e } = await sb.from(tabelle).insert(rest);
    if (e) { console.error(e); return meldung("Zurückholen hat nicht geklappt.", true); }
    await neuLadenUndZeichnen();
    meldung("Wieder da.");
  } });
  return true;
}

async function notizHinzufuegen() {
  const feld = $("#t-neue-notiz");
  const text = feld.value.trim();
  if (!text) return feld.focus();
  feld.value = "";
  notizFeldHoehe(feld);
  if (!bearbeiteterTermin) {
    entwurfNotizen.push(text);
    zeichneNotizen();
    return feld.focus();
  }
  const { error } = await sb.from("notizen").insert({ text, termin_id: bearbeiteterTermin.id, von: S.userId });
  if (error) { console.error(error); feld.value = text; return meldung("Notiz konnte nicht gespeichert werden.", true); }
  await neuLadenUndZeichnen();
}
function notizFeldHoehe(feld) { feld.style.height = "auto"; feld.style.height = `${Math.min(feld.scrollHeight, 200)}px`; }
$("#t-notiz-dazu").addEventListener("click", notizHinzufuegen);
$("#t-neue-notiz").addEventListener("input", (e) => notizFeldHoehe(e.target));
// Enter fügt hinzu (Umschalt+Enter für eine neue Zeile), statt den ganzen Termin zu speichern
$("#t-neue-notiz").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); notizHinzufuegen(); }
});
$("#t-notiz-liste").addEventListener("click", async (e) => {
  const entwurfWeg = e.target.closest("[data-notiz-entwurf-weg]");
  if (entwurfWeg) { entwurfNotizen.splice(Number(entwurfWeg.dataset.notizEntwurfWeg), 1); return zeichneNotizen(); }
  const bearb = e.target.closest("[data-notiz-bearbeiten]");
  if (bearb) {
    notizInBearbeitung = bearb.dataset.notizBearbeiten;
    zeichneNotizen();
    const f = $(`[data-notiz-feld="${notizInBearbeitung}"]`);
    if (f) { f.focus(); f.setSelectionRange(f.value.length, f.value.length); }
    return;
  }
  if (e.target.closest("[data-notiz-abbrechen]")) { notizInBearbeitung = null; return zeichneNotizen(); }
  const speichern = e.target.closest("[data-notiz-speichern]");
  if (speichern) {
    const id = speichern.dataset.notizSpeichern;
    const text = $(`[data-notiz-feld="${id}"]`).value.trim();
    if (!text) return meldung("Eine leere Notiz kann nicht gespeichert werden. Zum Entfernen das Kreuz antippen.", true);
    const { error } = await sb.from("notizen").update({ text }).eq("id", id);
    if (error) { console.error(error); return meldung("Ändern hat nicht geklappt.", true); }
    notizInBearbeitung = null;
    return neuLadenUndZeichnen();
  }
  const weg = e.target.closest("[data-notiz-weg]");
  if (weg) {
    const n = S.notizen.find((x) => x.id === weg.dataset.notizWeg);
    if (!n) return;
    if (n.von === S.userId) return loeschenMitRueckgaengig("notizen", n, "Notiz gelöscht.");
    // Fremde Notizen (nur Admin) kann die Datenbank nicht unter fremdem Namen zurückholen: nachfragen
    if (!confirm(`Die Notiz von ${nameVon(n.von) || "jemand anderem"} löschen?`)) return;
    const { error } = await sb.from("notizen").delete().eq("id", weg.dataset.notizWeg);
    if (error) { console.error(error); return meldung("Löschen hat nicht geklappt.", true); }
    return neuLadenUndZeichnen();
  }
});

function zeichneUnterpunkte() {
  const liste = $("#t-unterpunkte");
  if (!bearbeiteterTermin) {
    $("#t-sortier-leiste").hidden = true;
    liste.innerHTML = entwurfPunkte
      .map((titel, i) => `<li class="punkt"><span class="punkt-text"><span class="punkt-titel">${esc(titel)}</span></span>
        <button type="button" class="punkt-weg" data-entwurf-weg="${i}" aria-label="Entfernen">${ico("x")}</button></li>`)
      .join("");
    $("#t-punkte-hinweis").textContent = entwurfPunkte.length
      ? "Wer sich kümmert und bis wann: nach dem Speichern auf die Aufgabe tippen."
      : "";
    return;
  }
  const punkte = unterpunkteVon(bearbeiteterTermin.id);
  liste.innerHTML = punkte
    .map((a, i) => {
      const wer = werVon(a);
      const meta = bloecke([wer ? `${ico("person")} ${esc(wer)}` : "", fristText(a)]);
      const pfeile = punkteSortieren
        ? `<button type="button" class="punkt-pfeil" data-punkt-hoch="${a.id}" aria-label="Nach oben" ${punkte[i - 1]?.status !== a.status ? "disabled" : ""}>${ico("hoch")}</button>
           <button type="button" class="punkt-pfeil" data-punkt-runter="${a.id}" aria-label="Nach unten" ${punkte[i + 1]?.status !== a.status ? "disabled" : ""}>${ico("runter")}</button>`
        : "";
      return `<li class="punkt${a.status === "erledigt" ? " erledigt" : ""} ${fristZustand(a)}" data-id="${a.id}">
        <input type="checkbox" data-punkt-haken="${a.id}" ${a.status === "erledigt" ? "checked" : ""} aria-label="${esc(a.titel)} erledigt">
        <button type="button" class="punkt-text" data-punkt-bearbeiten="${a.id}">
          <span class="punkt-titel">${esc(a.titel)}</span><span class="punkt-meta">${meta}</span>
        </button>${pfeile}</li>`;
    })
    .join("");
  $("#t-sortier-leiste").hidden = punkte.length < 2;
  $("#t-sortieren").innerHTML = punkteSortieren ? `${ico("check")} Fertig` : `${ico("sortieren")} Sortieren`;
  $("#t-sortieren").classList.toggle("aktiv", punkteSortieren);
  $("#t-nach-datum").hidden = !punkteSortieren;
  $("#t-punkte-hinweis").textContent = punkte.length
    ? "Tippe auf eine Aufgabe, um festzulegen, wer sie bis wann erledigt."
    : "Noch keine Aufgaben.";
}

async function punktHinzufuegen() {
  const feld = $("#t-neuer-punkt");
  const titel = feld.value.trim();
  if (!titel) return feld.focus();
  feld.value = "";
  if (!bearbeiteterTermin) {
    entwurfPunkte.push(titel);
    zeichneUnterpunkte();
    return feld.focus();
  }
  const { error } = await sb.from("aufgaben").insert({ titel, termin_id: bearbeiteterTermin.id });
  if (error) { feld.value = titel; return meldung("Hinzufügen hat nicht geklappt.", true); }
  await neuLadenUndZeichnen();
  feld.focus();
}
$("#t-punkt-dazu").addEventListener("click", punktHinzufuegen);
// Enter im Feld fügt hinzu, statt den ganzen Termin zu speichern
$("#t-neuer-punkt").addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); punktHinzufuegen(); }
});

$("#t-unterpunkte").addEventListener("click", (e) => {
  const weg = e.target.closest("[data-entwurf-weg]");
  if (weg) { entwurfPunkte.splice(Number(weg.dataset.entwurfWeg), 1); return zeichneUnterpunkte(); }
  const bearb = e.target.closest("[data-punkt-bearbeiten]");
  if (bearb) return oeffneAufgabe(S.aufgaben.find((a) => a.id === bearb.dataset.punktBearbeiten));
  const pfeil = e.target.closest("[data-punkt-hoch], [data-punkt-runter]");
  if (pfeil && bearbeiteterTermin) {
    const richtung = pfeil.dataset.punktHoch ? "hoch" : "runter";
    const a = S.aufgaben.find((x) => x.id === (pfeil.dataset.punktHoch || pfeil.dataset.punktRunter));
    if (a) verschiebe(a, richtung, unterpunkteVon(bearbeiteterTermin.id).map((x) => x.id));
  }
});
$("#t-sortieren").addEventListener("click", () => {
  punkteSortieren = !punkteSortieren;
  zeichneUnterpunkte();
});
$("#t-nach-datum").addEventListener("click", async () => {
  if (!bearbeiteterTermin) return;
  const { error } = await sb.rpc("aufgaben_nach_datum", { nur_termin: bearbeiteterTermin.id });
  if (error) return meldung("Das hat nicht geklappt.", true);
  meldung("Aufgaben nach Datum sortiert.");
  await neuLadenUndZeichnen();
});
$("#t-unterpunkte").addEventListener("change", async (e) => {
  const haken = e.target.closest("[data-punkt-haken]");
  if (!haken) return;
  const a = S.aufgaben.find((x) => x.id === haken.dataset.punktHaken);
  if (a) await aendereAufgabe(a, { status: haken.checked ? "erledigt" : standVorErledigt.get(a.id) || "offen" });
});

// In der Ansicht getippte, noch nicht hinzugefügte Aufgaben und Notizen gehen nicht verloren
async function offeneEingabenSichern() {
  const t = bearbeiteterTermin;
  if (!t || terminModus !== "ansicht") return;
  const titel = $("#t-neuer-punkt").value.trim();
  const text = $("#t-neue-notiz").value.trim();
  $("#t-neuer-punkt").value = "";
  $("#t-neue-notiz").value = "";
  if (!titel && !text) return;
  const ergebnisse = await Promise.all([
    titel ? sb.from("aufgaben").insert({ titel, termin_id: t.id }) : {},
    text ? sb.from("notizen").insert({ text, termin_id: t.id, von: S.userId }) : {},
  ]);
  const fehler = ergebnisse.map((x) => x.error).filter(Boolean);
  if (fehler.length) { console.error(fehler); meldung(`Nicht gespeichert: „${titel || text}“. Bitte noch einmal eintragen.`, true); }
  else meldung(titel && text ? "Aufgabe und Notiz hinzugefügt." : titel ? "Aufgabe hinzugefügt." : "Notiz hinzugefügt.");
  neuLadenUndZeichnen();
}

dT.addEventListener("close", () => {
  if (!bearbeiteterTermin) nachAnlegen.termin = null;
  else offeneEingabenSichern();
  dT._stand = null;
});

// Nach dem Speichern im selben Fenster zur Ansicht wechseln (falls es noch offen ist)
function zurAnsicht(vorher, id) {
  const t = terminVon(id);
  if (!dT.open || bearbeiteterTermin !== vorher || !t) return;
  oeffneTermin(t);
  sanftZeigen($("#form-termin"));
}

speichernMit(dT, async () => {
  // Alle Werte vor dem ersten Warten festhalten: Was danach geöffnet wird, darf nichts mehr ändern
  const t = bearbeiteterTermin;
  const extern = $("#t-extern").checked;
  const zustaendig = extern ? $("#t-wer").value || null : null;
  const nochmal = "Speichern hat nicht geklappt. Bitte noch einmal versuchen.";
  if (t?.quelle) {
    // Termin von der Website: nur unsere Ergänzungen speichern
    const { error } = await sb.from("termine")
      .update({ zustaendig, projekt_id: $("#t-projekt").value || null, gehoert_zu: $("#t-gehoert").value || null })
      .eq("id", t.id);
    if (error) { console.error(error); return meldung(nochmal, true); }
    await neuLadenUndZeichnen();
    zurAnsicht(t, t.id);
    return meldung("Gespeichert.");
  }
  const ohneDatum = !extern && $("#t-ohne-datum").checked;
  if (ohneDatum && !$("#t-projekt").value) return meldung("Termine ohne Datum gehören zu einem Projekt. Bitte wähle unten ein Projekt aus.", true);
  const datum = ohneDatum ? null : $("#t-datum").value;
  let bis = ohneDatum ? null : $("#t-bis").value || null;
  const start = ohneDatum || $("#t-ganztags").checked ? null : $("#t-start").value || null;
  const ende = start ? $("#t-ende").value || null : null;
  if (bis && bis < datum) return meldung("Der letzte Tag liegt vor dem ersten Tag.", true);
  if (bis === datum) bis = null;
  if (!bis && endeVorBeginn(start, ende)) return meldung(ENDE_VOR_BEGINN, true);

  const titel = $("#t-titel").value.trim() || projektVon($("#t-projekt").value)?.name || "";
  if (!titel) return meldung("Bitte gib dem Termin einen Titel.", true);
  const mitSchichten = !extern && $("#t-mit-schichten").checked && entwurfSchichten.length > 0;
  const schichtFehler = schichtenPruefen(mitSchichten);
  if (schichtFehler) return meldung(schichtFehler, true);
  const schichten = mitSchichten ? entwurfSchichten.map((x) => ({ ...x })) : [];
  if (t && !mitSchichten) {
    const belegt = schichtenVon(t.id).reduce((n, x) => n + eintraegeVon(x.id).length, 0);
    if (belegt && !confirm(`Die Schichten werden entfernt, obwohl sich schon ${belegt === 1 ? "jemand eingetragen hat" : `${belegt} Personen eingetragen haben`}. Trotzdem speichern?`)) return;
  }
  // Ohne eigene Uhrzeit gilt die Zeit von der ersten bis zur letzten Schicht
  let start2 = start, ende2 = ende;
  if (mitSchichten && !start && !ohneDatum && !$("#t-ganztags").checked) {
    const zeiten = schichten.map((x) => [x.start_zeit, x.end_zeit]).flat().sort();
    start2 = zeiten[0]; ende2 = zeiten[zeiten.length - 1];
  }
  const daten = {
    titel,
    datum,
    bis_datum: bis,
    start_zeit: start2,
    end_zeit: ende2,
    ort: leer($("#t-ort").value),
    beschreibung: leer($("#t-notiz").value),
    projekt_id: $("#t-projekt").value || null,
    extern,
    zustaendig,
    gehoert_zu: extern ? $("#t-gehoert").value || null : null,
    mit_schichten: mitSchichten,
  };
  // Neuer Termin: auch noch nicht hinzugefügter Text zählt mit
  const punkte = t ? [] : [...entwurfPunkte, $("#t-neuer-punkt").value.trim()].filter(Boolean);
  const notizen = t ? [] : [...entwurfNotizen, $("#t-neue-notiz").value.trim()].filter(Boolean);
  const nachher = nachAnlegen.termin;

  let id = t?.id;
  const luecken = [];
  if (t) {
    const { error } = await sb.from("termine").update(daten).eq("id", id);
    if (error) { console.error(error); return meldung(nochmal, true); }
  } else {
    const { data, error } = await sb.from("termine").insert(daten).select("id").single();
    if (error) { console.error(error); return meldung(nochmal, true); }
    id = data.id;
    if (punkte.length) {
      const { error: e2 } = await sb.from("aufgaben").insert(punkte.map((titel) => ({ titel, termin_id: id })));
      if (e2) { console.error(e2); luecken.push("die Aufgaben"); }
    }
    if (notizen.length) {
      const { error: e3 } = await sb.from("notizen").insert(notizen.map((text) => ({ text, termin_id: id, von: S.userId })));
      if (e3) { console.error(e3); luecken.push("die Notizen"); }
    }
  }
  if (!(await schichtenSpeichern(id, schichten))) luecken.push("die Schichten");
  await neuLadenUndZeichnen();
  if (nachher) {
    // Aus einer Auswahlliste angelegt: dort auswählen
    nachAnlegen.termin = null;
    dT.close("gespeichert");
    nachher(id);
  } else {
    // Danach die schlanke Ansicht zeigen – dort lassen sich gleich Aufgaben anlegen
    zurAnsicht(t, id);
  }
  if (luecken.length) meldung(`Termin gespeichert, aber ${luecken.join(" und ")} nicht vollständig.`, true);
  else meldung(t ? "Termin gespeichert." : "Termin eingetragen.");
});

$("#t-loeschen").addEventListener("click", async () => {
  const t = bearbeiteterTermin;
  if (!t) return;
  const n = unterpunkteVon(t.id).length;
  const frage = n
    ? `Den Termin „${t.titel}“ und seine ${n} Aufgaben wirklich löschen?`
    : `Den Termin „${t.titel}“ wirklich löschen?`;
  if (!confirm(frage)) return;
  const { error } = await sb.from("termine").delete().eq("id", t.id);
  if (error) return meldung("Löschen hat nicht geklappt.", true);
  dT.close();
  meldung("Termin gelöscht.");
  await neuLadenUndZeichnen();
});

// ------------------------------------------------------------------
//  Aufgaben
// ------------------------------------------------------------------
const SPALTEN = [
  { status: "in_arbeit", titel: "In Arbeit" },
  { status: "offen", titel: "Offen" },
  { status: "erledigt", titel: "Erledigt" },
];

function zeichneAufgaben() {
  // Projekt-Auswahl aktuell halten
  const auswahl = $("#aufgaben-projekt");
  const aktive = S.projekte.filter((p) => !p.abgeschlossen || p.id === S.projektFilter).sort(nachText("name"));
  if (S.projektFilter && !projektVon(S.projektFilter)) S.projektFilter = "";
  auswahl.innerHTML =
    `<option value="">Alle Projekte</option>` +
    aktive.map((p) => `<option value="${p.id}">${esc(p.name)}${p.in_planung ? " (in Planung)" : ""}</option>`).join("");
  auswahl.value = S.projektFilter;
  auswahl.hidden = !S.projekte.length;

  let liste = S.aufgaben;
  if (S.filter === "meine") liste = liste.filter((a) => a.zustaendig === S.userId);
  if (S.filter === "niemand") liste = liste.filter((a) => !istVergeben(a));
  if (S.projektFilter) liste = liste.filter((a) => projektIdVonAufgabe(a) === S.projektFilter);

  let html = "";
  // „Ohne Zuständige“: keine Spalte „In Arbeit“ – wer „Mach ich“ tippt, übernimmt die Aufgabe ja
  const spalten = S.filter === "niemand" ? SPALTEN.filter((sp) => sp.status !== "in_arbeit") : SPALTEN;
  $("#aufgaben-board").classList.toggle("zwei-spalten",
    spalten.length === 2 || !liste.some((a) => a.status === "in_arbeit"));
  for (const sp of spalten) {
    let teil = liste.filter((a) => a.status === sp.status);
    if (sp.status === "in_arbeit" && !teil.length) continue;   // leere Spalte „In Arbeit“ ausblenden
    teil = sp.status === "erledigt"
      ? teil.sort((x, y) => ((x.erledigt_am || "") < (y.erledigt_am || "") ? 1 : -1))
      : teil.sort(nachPosition);
    const key = "board-" + sp.status;
    S.listen[key] = teil.map((a) => a.id);
    const karten = teil.map((a) => aufgabeHtml(a, { mitProjekt: !S.projektFilter, liste: key })).join("") || `<p class="leer">Nichts hier.</p>`;
    html += `<section class="spalte"><h2>${sp.titel} <span class="anzahl">${teil.length}</span></h2>
      ${sp.status === "erledigt" && teil.length ? `<details ${klapp("aufgaben-erledigt")}><summary>Anzeigen</summary>${karten}</details>` : karten}
    </section>`;
  }
  $("#aufgaben-board").innerHTML = html;
  // Heute fällig und überfällig: zusätzlich ganz oben (überfällige zuerst, dann nach Frist)
  const dringend = liste
    .filter((a) => fristZustand(a))
    .sort((x, y) => (fristZustand(x) === fristZustand(y) ? 0 : fristZustand(x) === "ist-ueberfaellig" ? -1 : 1)
      || (STATUS_RANG[x.status] ?? 1) - (STATUS_RANG[y.status] ?? 1)
      || `${x.faellig}${x.faellig_zeit || ""}`.localeCompare(`${y.faellig}${y.faellig_zeit || ""}`));
  $("#aufgaben-dringend").innerHTML = dringend.length
    ? `<h2 class="monat">Heute und überfällig <span class="anzahl">${dringend.length}</span></h2>
       <div class="dringend-liste">${dringend.map((a) => aufgabeHtml(a, { mitProjekt: !S.projektFilter })).join("")}</div>`
    : "";
  sortierKnoepfeAktualisieren();
}

function sortierKnoepfeAktualisieren() {
  $$('[data-aktion="sortieren-umschalten"]').forEach((b) => {
    b.innerHTML = S.sortieren ? `${ico("check")} Fertig` : `${ico("sortieren")} Sortieren`;
    b.classList.toggle("aktiv", S.sortieren);
  });
  $$('[data-aktion="nach-datum"]').forEach((b) => (b.hidden = !S.sortieren));
}

const standVorErledigt = new Map();       // Aufgabe → Stand, bevor sie abgehakt wurde
// Merkt sich, wo Karten und wie voll Balken sind; nach dem Neuzeichnen gleiten sie von dort an den neuen Platz
const BEWEGLICH = ".seite:not([hidden]) .aufgabe[data-id], dialog[open] .punkt[data-id]";
const flipName = (el) => `${el.closest("#aufgaben-dringend, #aufgaben-board, dialog, .seite")?.id}/${el.dataset.id}`;
const balkenName = (el) => el.closest("[data-termin], [data-projekt], .projekt-kopf")?.dataset.balken;
function mitBewegung(zeichnen) {
  if (wenigBewegung()) return zeichnen();
  const orte = new Map($$(BEWEGLICH).map((el) => [flipName(el), el.getBoundingClientRect()]));
  const breiten = new Map($$(".seite:not([hidden]) .fuellung").map((el) => [balkenName(el), el.style.width]));
  zeichnen();
  const art = { duration: 380, easing: "cubic-bezier(.32,.72,0,1)" };
  for (const el of $$(BEWEGLICH)) {
    const alt = orte.get(flipName(el));
    const neu = el.getBoundingClientRect();
    if (!alt?.height || !neu.height) continue;
    const dx = alt.left - neu.left, dy = alt.top - neu.top;
    if ((dx || dy) && Math.abs(dy) < innerHeight * 1.5) el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], art);
  }
  for (const el of $$(".seite:not([hidden]) .fuellung")) {
    const alt = breiten.get(balkenName(el));
    if (alt !== undefined && alt !== el.style.width) el.animate([{ width: alt }, { width: el.style.width }], { ...art, duration: 600 });
  }
}

// Erledigte Karte: Kreis füllt sich, dann gleitet sie zur Seite weg und die anderen rücken nach
async function karteVerabschieden(id) {
  if (wenigBewegung()) return;
  const karten = $$(`.seite:not([hidden]) .aufgabe[data-id="${id}"]`);
  karten.forEach((k) => k.classList.add("wird-erledigt"));
  await Promise.all(karten.map((k) => k.animate(
    [{ opacity: 1, transform: "none" }, { opacity: 1, transform: "none", offset: .4 }, { opacity: 0, transform: "translateX(48px)" }],
    { duration: 420, easing: "ease-in", fill: "forwards" }).finished.catch(() => {})));
}

async function aendereAufgabe(a, aenderung, text, verabschieden = false) {
  const vorher = { ...a };
  if (aenderung.status === "erledigt" && a.status !== "erledigt") standVorErledigt.set(a.id, a.status);
  // Speichern beginnt sofort, auch während die Karte noch weggleitet
  const anfrage = Promise.resolve(sb.from("aufgaben").update(aenderung).eq("id", a.id));
  if (verabschieden) await karteVerabschieden(a.id);
  const jetzt = S.aufgaben.find((x) => x.id === a.id) || a;   // inzwischen evtl. neu geladen
  Object.assign(jetzt, aenderung);
  mitBewegung(zeichneAlles);
  const { error } = await anfrage;
  if (error) {                            // bei Fehler zurücknehmen
    Object.assign(S.aufgaben.find((x) => x.id === a.id) || a, vorher);
    zeichneAlles();
    return meldung("Das hat nicht geklappt. Bitte noch einmal versuchen.", true);
  }
  if (text) meldung(text, false, aenderung.status === "erledigt"
    ? { text: "Rückgängig", tun: () => aendereAufgabe(S.aufgaben.find((x) => x.id === a.id) || a, { status: vorher.status }) }
    : null);
}

function aufgabenAktion(a, tun, liste) {
  switch (tun) {
    case "hoch":
    case "runter": return verschiebe(a, tun, S.listen[liste] || []);
    case "bearbeiten": return oeffneAufgabe(a);
    case "nehmen": return aendereAufgabe(a, { zustaendig: S.userId, status: "in_arbeit" }, "Danke, die Aufgabe gehört jetzt dir.");
    case "anfangen": return aendereAufgabe(a, { status: "in_arbeit" });
    case "zurueck": return aendereAufgabe(a, { status: "offen" });
    case "erledigt": return aendereAufgabe(a, { status: "erledigt" }, "Erledigt – super!", true);
    case "oeffnen": return aendereAufgabe(a, { status: "offen" });
    case "duplizieren": return dupliziereAufgabe(a);
  }
}

// --- Reihenfolge von Hand ---
// Sortiert wird innerhalb desselben Stands („In Arbeit“ steht immer vor „Offen“)
const gleicherStand = (ids, a) => ids.filter((id) => S.aufgaben.find((x) => x.id === id)?.status === a.status);
async function verschiebe(a, richtung, ids) {
  ids = gleicherStand(ids, a);
  const i = ids.indexOf(a.id);
  const schritt = richtung === "hoch" ? -1 : 1;
  const nachbar = S.aufgaben.find((x) => x.id === ids[i + schritt]);
  if (i < 0 || !nachbar) return;
  const dahinter = S.aufgaben.find((x) => x.id === ids[i + 2 * schritt]);
  const neu = dahinter ? (nachbar.position + dahinter.position) / 2 : nachbar.position + schritt * 1000;
  await aendereAufgabe(a, { position: neu });
  // Fokus auf demselben Knopf lassen, damit man mehrmals tippen kann
  const knopf = $(`[data-id="${a.id}"] [data-tun="${richtung}"]`) || $(`[data-punkt-${richtung}="${a.id}"]`);
  if (knopf && !knopf.disabled) knopf.focus();
}

async function alleNachDatum() {
  if (!confirm("Eigene Reihenfolge verwerfen und alle Aufgaben wieder nach Datum sortieren?")) return;
  const { error } = await sb.rpc("aufgaben_nach_datum", {});
  if (error) return meldung("Das hat nicht geklappt.", true);
  meldung("Nach Datum sortiert.");
  await neuLadenUndZeichnen();
}

// --- Aufgaben-Dialog ---
const dA = $("#dialog-aufgabe");
let bearbeiteteAufgabe = null;

function personenOptionen(select, gewaehlt, mitExtern = false) {
  const aktive = S.profile.filter((p) => p.aktiv || p.id === gewaehlt);
  select.innerHTML =
    `<option value="">— noch niemand —</option>` +
    aktive.map((p) => `<option value="${p.id}">${esc(nameVon(p.id))}${p.id === S.userId ? " (ich)" : ""}</option>`).join("") +
    (mitExtern ? `<option value="extern">Jemand anderes …</option>` : "");
  select.value = gewaehlt || "";
}

function externFeldUmschalten() {
  const extern = $("#a-wer").value === "extern";
  $("#a-extern").hidden = !extern;
  if (!extern) $("#a-extern").value = "";
}
$("#a-wer").addEventListener("change", () => {
  externFeldUmschalten();
  if ($("#a-wer").value === "extern") $("#a-extern").focus();
});

function personenAuswahl(a) {
  personenOptionen($("#a-wer"), a?.zustaendig_extern ? "extern" : a?.zustaendig, true);
  // Vorschläge: externe Namen, die schon einmal vorkamen
  const bekannt = [...new Set(S.aufgaben.map((x) => x.zustaendig_extern).filter(Boolean))].sort((x, y) => x.localeCompare(y, "de"));
  $("#a-extern-liste").innerHTML = bekannt.map((n) => `<option value="${esc(n)}">`).join("");
  externFeldUmschalten();
  $("#a-extern").value = a?.zustaendig_extern || "";
}

function terminAuswahl(gewaehlt) {
  // Kommende Termine und die der letzten 30 Tage, dazu der aktuell gewählte
  const grenze = isoTag(new Date(Date.now() - 30 * 86400000));
  const liste = S.termine.filter((t) => !t.datum || (t.bis_datum || t.datum) >= grenze || t.id === gewaehlt);
  $("#a-termin").innerHTML =
    `<option value="">— keinem Termin —</option>` +
    liste.map((t) => `<option value="${t.id}">${esc(kurzesDatum(t.datum))} – ${esc(t.titel)}${t.extern ? " (extern)" : ""}</option>`).join("") +
    `<option value="__neu">Neuen Termin erstellen …</option>`;
  $("#a-termin").value = gewaehlt || "";
  $("#a-termin").dataset.vorher = $("#a-termin").value;
}

// „Neues Projekt / Neuen Termin erstellen“ direkt aus der Auswahlliste.
// Nach dem Speichern wird das Neue in der Liste ausgewählt.
const nachAnlegen = { projekt: null, termin: null };
const neuAusAuswahl = {
  "t-projekt": () => ["projekt", (id) => { projektOptionen($("#t-projekt"), id); titelVorgabeAktualisieren(); }],
  "a-projekt": () => ["projekt", (id) => projektOptionen($("#a-projekt"), id)],
  "a-termin": () => ["termin", (id) => { terminAuswahl(id); projektAnzeigeAktualisieren(); zeitFeldUmschalten(); },
    { projekt_id: $("#a-projekt-bereich").hidden ? null : $("#a-projekt").value || null }],
};
document.addEventListener("change", (e) => {
  const sel = e.target;
  if (!(sel instanceof HTMLSelectElement) || !neuAusAuswahl[sel.id]) return;
  if (sel.value !== "__neu") { sel.dataset.vorher = sel.value; return; }
  // Auswahl zurücksetzen, bis das Neue gespeichert ist; andere Reaktionen auf die Änderung unterdrücken
  sel.value = sel.dataset.vorher || "";
  e.stopImmediatePropagation();
  const [art, fertig, vorgabe = {}] = neuAusAuswahl[sel.id]();
  nachAnlegen[art] = fertig;
  if (art === "projekt") oeffneProjekt(null, vorgabe);
  else oeffneTermin(null, vorgabe);
}, true);

// Unterpunkte haben kein eigenes Projekt: Es gilt das Projekt ihres Termins.
let letzterTermin = null;
function projektAnzeigeAktualisieren() {
  const t = terminVon($("#a-termin").value);
  $("#a-projekt-bereich").hidden = !!t;
  const info = $("#a-projekt-vom-termin");
  info.hidden = !t;
  if (t) {
    const p = projektVon(t.projekt_id);
    info.innerHTML = p
      ? `${ico("ordner")} Projekt: <strong>${esc(p.name)}</strong> (vom Termin)`
      : "Der Termin gehört zu keinem Projekt.";
  } else if (letzterTermin) {
    // Vom Termin gelöst: bisheriges Projekt übernehmen, damit nichts aus dem Projekt fällt
    const vorher = terminVon(letzterTermin)?.projekt_id;
    if (vorher && !$("#a-projekt").value) projektOptionen($("#a-projekt"), vorher);
  }
  letzterTermin = t ? t.id : null;
}
$("#a-termin").addEventListener("change", projektAnzeigeAktualisieren);

// Gehört die Aufgabe zu einem Termin, öffnet sich die Datumsauswahl am Tag des Termins.
// Das ist nur ein Vorschlag (data-vorschlag): Ohne Auswahl bleibt die Frist leer.
const fristFeld = $("#a-faellig");
const fristWert = () => (fristFeld.dataset.vorschlag ? "" : fristFeld.value);
// Uhrzeit nur zusammen mit einem Datum; „Am Tag des Termins“ als Abkürzung, solange keins gewählt ist
function zeitFeldUmschalten() {
  const ohneDatum = !fristWert();
  $("#a-zeit").disabled = ohneDatum;
  if (ohneDatum) $("#a-zeit").value = "";
  const t = terminVon($("#a-termin").value);
  const knopf = $("#a-termin-tag");
  knopf.hidden = !ohneDatum || !t?.datum;
  if (t?.datum) knopf.textContent = `Am Tag des Termins (${kurzesDatum(t.datum)})`;
}
function fristGewaehlt() {
  delete fristFeld.dataset.vorschlag;
  if (fristFeld.value) $("#a-abstand-hinweis").hidden = true;
  zeitFeldUmschalten();
}
fristFeld.addEventListener("change", fristGewaehlt);
fristFeld.addEventListener("input", fristGewaehlt);
function fristVorschlagen() {
  const t = terminVon($("#a-termin").value);
  if (fristFeld.value || !t?.datum) return;
  fristFeld.value = t.datum;
  fristFeld.dataset.vorschlag = "1";
}
fristFeld.addEventListener("pointerdown", fristVorschlagen);
fristFeld.addEventListener("focus", fristVorschlagen);
fristFeld.addEventListener("blur", () => {
  if (!fristFeld.dataset.vorschlag) return;
  delete fristFeld.dataset.vorschlag;
  fristFeld.value = "";
});
$("#a-termin-tag").addEventListener("click", () => {
  const t = terminVon($("#a-termin").value);
  if (!t?.datum) return;
  fristFeld.value = t.datum;
  fristGewaehlt();
});
$("#a-termin").addEventListener("change", zeitFeldUmschalten);

function oeffneAufgabe(a = null, vorgabe = {}) {
  bearbeiteteAufgabe = a;
  $("#aufgabe-ueberschrift").textContent = a ? "Aufgabe bearbeiten" : "Neue Aufgabe";
  $("#a-titel").value = a?.titel || "";
  personenAuswahl(a);
  delete fristFeld.dataset.vorschlag;
  fristFeld.value = a?.faellig || "";
  $("#a-zeit").value = uhr(a?.faellig_zeit);
  $("#a-abstand-hinweis").hidden = !(a && !a.faellig && a.frist_abstand != null);
  if (a && a.frist_abstand != null) $("#a-abstand-hinweis").textContent = `Frist: ${abstandText(a.frist_abstand, a.frist_zeit)}. Sie wird zum Datum, sobald der Termin eins hat.`;
  $("#a-status").value = a?.status || "offen";
  $("#a-notiz").value = a?.beschreibung || "";
  terminAuswahl(a ? a.termin_id : vorgabe.termin_id);
  projektOptionen($("#a-projekt"), a ? a.projekt_id : vorgabe.projekt_id);
  letzterTermin = null;
  projektAnzeigeAktualisieren();
  zeitFeldUmschalten();
  $("#a-loeschen").hidden = !a;
  $("#a-duplizieren").hidden = !a;
  dA.returnValue = "";
  standMerken(dA);
  dA.showModal();
  if (!a && !istTouch()) $("#a-titel").focus();
}

dA.addEventListener("close", () => { dA._stand = null; });
speichernMit(dA, async () => {
  const a = bearbeiteteAufgabe;
  const faellig = fristWert() || null;
  const daten = {
    titel: $("#a-titel").value.trim(),
    zustaendig: ($("#a-wer").value !== "extern" && $("#a-wer").value) || null,
    zustaendig_extern: $("#a-wer").value === "extern" ? leer($("#a-extern").value) : null,
    faellig,
    faellig_zeit: (faellig && $("#a-zeit").value) || null,
    status: $("#a-status").value,
    beschreibung: leer($("#a-notiz").value),
    termin_id: $("#a-termin").value || null,
    // Mit Termin gilt dessen Projekt (die Datenbank erzwingt das ebenfalls)
    projekt_id: $("#a-termin").value ? null : $("#a-projekt").value || null,
  };
  const { error } = await (a ? sb.from("aufgaben").update(daten).eq("id", a.id) : sb.from("aufgaben").insert(daten));
  if (error) { console.error(error); return meldung("Speichern hat nicht geklappt. Bitte noch einmal versuchen.", true); }
  await neuLadenUndZeichnen();
  if (dA.open && bearbeiteteAufgabe === a) dA.close("gespeichert");
  meldung(a ? "Gespeichert." : "Aufgabe angelegt.");
});

$("#a-duplizieren").addEventListener("click", () => {
  const a = bearbeiteteAufgabe;
  if (!a || !darfSchliessen(dA)) return;
  dA.close("abbrechen");
  dupliziereAufgabe(a);
});
$("#a-loeschen").addEventListener("click", async () => {
  const a = bearbeiteteAufgabe;
  if (!a) return;
  dA.close();
  await loeschenMitRueckgaengig("aufgaben", a, `„${a.titel}“ gelöscht.`);
});

// ------------------------------------------------------------------
//  Projekte
// ------------------------------------------------------------------
function projektZahlen(p) {
  const h = heute();
  const aufgaben = S.aufgaben.filter((a) => projektIdVonAufgabe(a) === p.id);
  const erledigt = aufgaben.filter((a) => a.status === "erledigt").length;
  const termine = S.termine.filter((t) => t.projekt_id === p.id);
  const terminSchluessel = (t) => t.datum + (t.start_zeit || "00:00");
  const naechster = termine
    .filter((t) => (t.bis_datum || t.datum) >= h)
    .sort((a, b) => terminSchluessel(a).localeCompare(terminSchluessel(b)))[0] || null;
  const letzter = naechster ? null : termine
    .filter((t) => (t.bis_datum || t.datum) < h)
    .sort((a, b) => terminSchluessel(b).localeCompare(terminSchluessel(a)))[0] || null;
  // Für Balken und Zählung zählen nur die eigenen Aufgaben des Projekts (ohne Termin);
  // Unterpunkte haben ihren eigenen Balken am Termin.
  const freie = aufgaben.filter((a) => !a.termin_id);
  const freieErledigt = freie.filter((a) => a.status === "erledigt").length;
  const punkteNaechster = naechster ? unterpunkteVon(naechster.id) : [];
  // Für den Balken in der Übersicht: Aufgaben ohne Termin, die des nächsten Termins und
  // die von vergangenen Terminen, die noch nicht abgeschlossen sind
  const terminZaehlt = (t) => {
    if (!t || !t.datum) return false;
    if (t.id === naechster?.id) return true;
    return (t.bis_datum || t.datum) < h && unterpunkteVon(t.id).some((a) => a.status !== "erledigt");
  };
  const aktuell = aufgaben.filter((a) => !a.termin_id || terminZaehlt(termine.find((t) => t.id === a.termin_id)));
  const aktuellErledigt = aktuell.filter((a) => a.status === "erledigt").length;
  return {
    aufgaben, erledigt, offen: aufgaben.length - erledigt, termine, naechster, letzter,
    aktuell, aktuellErledigt, aktuellOffen: aktuell.length - aktuellErledigt,
    freie, freieErledigt, freieOffen: freie.length - freieErledigt,
    punkteNaechster, punkteNaechsterErledigt: punkteNaechster.filter((a) => a.status === "erledigt").length,
  };
}

const balken = (anteil) => `<span class="fortschritt" aria-hidden="true"><span style="width:${Math.round(anteil * 100)}%"></span></span>`;
// Balken mit Beschriftung darauf, über die volle Breite
function fortschritt(erledigt, gesamt, wort = "erledigt") {
  const anteil = gesamt ? erledigt / gesamt : 0;
  return `<span class="fortschritt-text${erledigt === gesamt ? " fertig" : ""}" role="img" aria-label="${erledigt} von ${gesamt} ${wort}">
    <span class="fuellung" style="width:${Math.round(anteil * 100)}%"></span>
    <span class="label">${ico("haken")} ${erledigt} von ${gesamt} ${wort}</span></span>`;
}

function zeichneProjekte() {
  const detail = $("#projekt-detail");
  const uebersicht = $("#projekte-uebersicht");
  const p = projektVon(S.projektOffen);
  if (S.projektOffen && !p) S.projektOffen = null;

  const archiv = $("#projekt-archiv");
  if (!p) {
    detail.hidden = true;
    uebersicht.hidden = S.projektArchiv;
    archiv.hidden = !S.projektArchiv;
    const karte = (x) => {
      const z = projektZahlen(x);
      const wer = nameVon(x.zustaendig);
      const meta = bloecke([
        wer ? `${ico("person")} ${esc(wer)}${x.zustaendig === S.userId ? " (ich)" : ""}` : "",
        z.naechster ? `${ico("kalender")} nächster Termin: ${esc(langesDatum(z.naechster.datum))}` : "",
        z.letzter ? `${ico("kalender")} letzter Termin: ${esc(langesDatum(z.letzter.datum))}` : "",
        !z.naechster && !z.letzter && z.termine.some((t) => !t.datum) ? `${ico("kalender")} Termin in Planung` : "",
        z.naechster && z.punkteNaechster.length ? `${ico("haken")} ${z.punkteNaechsterErledigt} von ${z.punkteNaechster.length}` : "",
        !z.freie.length && !z.termine.length ? "noch leer" : "",
        x.abgeschlossen ? `${ico("check")} abgeschlossen` : "",
      ]);
      const klasse = x.abgeschlossen ? " ist-abgeschlossen" : x.in_planung ? " ist-planung" : "";
      return `<div class="karte-zeile"><button class="projekt-karte${klasse}" data-projekt="${x.id}" data-balken="p-${x.id}">
        <strong>${ico("ordner")} ${esc(x.name)}</strong>
        ${x.beschreibung ? `<span class="beschreibung">${esc(x.beschreibung.length > 120 ? x.beschreibung.slice(0, 120) + " …" : x.beschreibung)}</span>` : ""}
        ${meta ? `<span class="meta">${meta}</span>` : ""}
        ${z.aktuellOffen ? fortschritt(z.aktuellErledigt, z.aktuell.length, z.aktuell.length === 1 ? "Aufgabe erledigt" : "Aufgaben erledigt") : ""}
      </button></div>`;
    };
    // Projekte mit kommenden Terminen zuerst, nach dem nächsten Termin; danach die übrigen nach Name
    const sortiert = (liste) => {
      const schluessel = new Map(liste.map((x) => {
        const n = projektZahlen(x).naechster;
        return [x.id, n ? n.datum + (n.start_zeit || "00:00") : null];
      }));
      return liste.sort((a, b) => {
        const sa = schluessel.get(a.id), sb = schluessel.get(b.id);
        if (sa && sb && sa !== sb) return sa.localeCompare(sb);
        if (sa && !sb) return -1;
        if (!sa && sb) return 1;
        return nachText("name")(a, b);
      });
    };
    const laufend = sortiert(S.projekte.filter((x) => !x.abgeschlossen && !x.in_planung));
    const planung = sortiert(S.projekte.filter((x) => !x.abgeschlossen && x.in_planung));
    const abgeschlossen = S.projekte.filter((x) => x.abgeschlossen);

    if (S.projektArchiv) {
      // Archiv: zuletzt aktive Projekte zuerst, nach Jahr gegliedert
      const zuletzt = (x) => {
        const t = projektZahlen(x).termine.map((y) => y.bis_datum || y.datum).filter(Boolean).sort().pop();
        const u = (x.updated_at || x.created_at || "").slice(0, 10);
        return [t, u].filter(Boolean).sort().pop() || "";
      };
      const liste = abgeschlossen.map((x) => [zuletzt(x), x]).sort((a, b) => b[0].localeCompare(a[0]) || nachText("name")(a[1], b[1]));
      let jahr = null;
      archiv.innerHTML = `
        <button class="knopf leise" data-aktion="projekte-zurueck">${ico("zurueck")} Alle Projekte</button>
        <h2 class="archiv-kopf">${ico("archiv")} Projekt-Archiv</h2>
        <p class="klein">Abgeschlossene Projekte mit allen Terminen und Aufgaben. Zum Nachschauen oder als Vorlage: Projekt öffnen und „Duplizieren“ tippen.</p>
        ${liste.map(([d, x]) => {
          const j = d.slice(0, 4);
          const kopf = j !== jahr ? `<h2 class="monat">${esc(j || "Ohne Datum")}</h2>` : "";
          jahr = j;
          return kopf + karte(x);
        }).join("") || `<p class="leer">Noch keine abgeschlossenen Projekte. Ein fertiges Projekt kommt über „Abschließen“ hierher.</p>`}`;
      return;
    }

    $("#projekt-archiv-anzahl").textContent = abgeschlossen.length
      ? `${abgeschlossen.length} abgeschlossene${abgeschlossen.length === 1 ? "s Projekt" : " Projekte"}`
      : "Hier landen abgeschlossene Projekte";
    $("#projekte-liste").innerHTML =
      laufend.map(karte).join("") ||
      `<p class="leer">${S.projekte.length ? "Gerade keine laufenden Projekte." : "Noch keine Projekte. Ein Projekt sammelt Termine und Aufgaben, z. B. „Neujahrsempfang“ oder „Wahlkampf“."}</p>`;
    $("#planung-liste").innerHTML =
      planung.map(karte).join("") ||
      `<p class="leer">Hier sammelt ihr Vorhaben, die noch nicht feststehen.</p>`;
    return;
  }

  uebersicht.hidden = true;
  archiv.hidden = true;
  detail.hidden = false;
  const z = projektZahlen(p);
  const h = heute();
  const kommende = z.termine.filter((t) => t.datum && (t.bis_datum || t.datum) >= h).sort(nachText("datum"));
  const vergangene = z.termine.filter((t) => t.datum && (t.bis_datum || t.datum) < h).sort(nachText("datum")).reverse();
  const inPlanung = z.termine.filter((t) => !t.datum).sort(nachText("titel"));
  const offen = z.freie.filter((a) => a.status !== "erledigt").sort(nachStatusUndPosition);
  S.listen["projekt-offen"] = offen.map((a) => a.id);
  const fertig = z.freie.filter((a) => a.status === "erledigt");
  const hatUnterpunkte = z.aufgaben.length > z.freie.length;

  detail.innerHTML = `
    <button class="knopf leise" data-aktion="projekte-zurueck">${p.abgeschlossen && S.projektArchiv ? `${ico("zurueck")} Projekt-Archiv` : `${ico("zurueck")} Alle Projekte`}</button>
    <div class="karte projekt-kopf karte-zeile" data-balken="kopf-${p.id}">
      <h2>${ico("ordner")} ${esc(p.name)}${p.abgeschlossen ? ' <span class="marke">abgeschlossen</span>' : p.in_planung ? ' <span class="marke planung">in Planung</span>' : ""}</h2>
      ${p.beschreibung ? `<p>${esc(p.beschreibung)}</p>` : ""}
      <p>${ico("person")} ${p.zustaendig ? `Zuständig: <strong>${esc(nameVon(p.zustaendig) || "?")}</strong>${p.zustaendig === S.userId ? " (ich)" : ""}` : "Noch niemand zuständig"}</p>
      ${z.aktuellOffen ? `<p>${fortschritt(z.aktuellErledigt, z.aktuell.length, z.aktuell.length === 1 ? "Aufgabe erledigt" : "Aufgaben erledigt")}</p>` : ""}
      ${p.in_planung && !p.abgeschlossen ? `<button class="knopf haupt breit" data-aktion="projekt-starten">${ico("start")} Projekt starten</button>` : ""}
      <div class="knopf-reihe">
        <button class="knopf" data-aktion="projekt-bearbeiten">${ico("stift")} Bearbeiten</button>
        ${p.abgeschlossen
          ? `<button class="knopf" data-aktion="projekt-aufnehmen">${ico("wieder")} Wieder aufnehmen</button>`
          : `<button class="knopf" data-aktion="projekt-abschliessen" title="Projekt abschließen und ins Projekt-Archiv verschieben">${ico("check")} Abschließen</button>`}
        <button class="knopf" data-dupl-projekt="${p.id}">${ico("kopie")} Duplizieren</button>
      </div>
    </div>

    <section class="projekt-detail-abschnitt">
      <h2>Termine</h2>
      <button class="knopf haupt breit" data-aktion="projekt-termin">${ico("plus")} Termin für dieses Projekt</button>
      <div class="detail-liste">
        ${kommende.map((t) => terminKarte(t, { mitProjekt: false })).join("") || (inPlanung.length ? "" : `<p class="leer">Keine kommenden Termine.</p>`)}
      </div>
      ${inPlanung.length ? `<h3 class="planung-kopf">In Planung <span class="klein">– noch ohne Datum</span></h3>
        ${inPlanung.map((t) => terminKarte(t, { mitProjekt: false })).join("")}` : ""}
      ${vergangene.length ? `<details class="einklappen" ${klapp("vergangen-" + p.id)}><summary>Vergangene Termine (${vergangene.length})</summary>
        ${vergangene.map((t) => terminKarte(t, { mitMarke: false, mitProjekt: false })).join("")}</details>` : ""}
    </section>

    <section class="projekt-detail-abschnitt">
      <div class="bereich-kopf">
        <h2>Aufgaben</h2>
        ${offen.length > 1 ? `<div class="sortier-leiste">
          <button class="knopf klein" data-aktion="nach-datum" hidden>${ico("kalender")} Nach Datum</button>
          <button class="knopf klein" data-aktion="sortieren-umschalten" title="Reihenfolge ändern">${ico("sortieren")} Sortieren</button>
        </div>` : ""}
      </div>
      ${hatUnterpunkte ? `<p class="klein">Hier stehen die Aufgaben des Projekts ohne Termin. Die Aufgaben der Termine findet ihr direkt bei den Terminen.</p>` : ""}
      <button class="knopf haupt breit" data-aktion="projekt-aufgabe">${ico("plus")} Aufgabe für dieses Projekt</button>
      <div class="detail-liste">
        ${offen.map((a) => aufgabeHtml(a, { mitProjekt: false, liste: "projekt-offen" })).join("") || `<p class="leer">Keine offenen Aufgaben.</p>`}
      </div>
      ${fertig.length ? `<details class="einklappen" ${klapp("erledigt-" + p.id)}><summary>Erledigt (${fertig.length})</summary>
        ${fertig.map((a) => aufgabeHtml(a, { mitProjekt: false })).join("")}</details>` : ""}
    </section>`;
  sortierKnoepfeAktualisieren();
}

// --- Projekt-Dialog ---
const dP = $("#dialog-projekt");
let bearbeitetesProjekt = null;

// Abschließen schiebt das Projekt ins Projekt-Archiv, „Wieder aufnehmen“ holt es zurück
async function projektAbschliessen(p, abschliessen) {
  const offen = projektZahlen(p).aufgaben.filter((a) => a.status !== "erledigt").length;
  if (abschliessen && !confirm(`„${p.name}“ abschließen und ins Projekt-Archiv verschieben?` +
      (offen ? `\n\n${offen === 1 ? "Eine Aufgabe ist" : `${offen} Aufgaben sind`} noch nicht erledigt.` : ""))) return;
  const { error } = await sb.from("projekte").update({ abgeschlossen: abschliessen }).eq("id", p.id);
  if (error) return meldung("Das hat nicht geklappt.", true);
  meldung(abschliessen ? "Projekt abgeschlossen – es liegt jetzt im Projekt-Archiv." : "Projekt wieder aufgenommen.");
  S.projektOffen = abschliessen ? null : p.id;
  S.projektArchiv = false;
  await neuLadenUndZeichnen();
  window.scrollTo(0, 0);
}

async function projektStarten(p) {
  const { error } = await sb.from("projekte").update({ in_planung: false }).eq("id", p.id);
  if (error) return meldung("Das hat nicht geklappt.", true);
  meldung("Projekt gestartet – es steht jetzt oben bei den Projekten.");
  await neuLadenUndZeichnen();
}

function oeffneProjekt(p = null, vorgabe = {}) {
  bearbeitetesProjekt = p;
  const planung = p ? !!p.in_planung : !!vorgabe.in_planung;
  $("#projekt-ueberschrift").textContent = p ? "Projekt bearbeiten" : planung ? "Neues Projekt in Planung" : "Neues Projekt";
  $("#p-planung").checked = planung;
  $("#p-name").value = p?.name || "";
  $("#p-beschreibung").value = p?.beschreibung || "";
  $("#p-abgeschlossen").checked = !!p?.abgeschlossen;
  personenOptionen($("#p-zustaendig"), p?.zustaendig);
  $("#p-abgeschlossen-zeile").hidden = !p;
  $("#p-loeschen").hidden = !p;
  dP.returnValue = "";
  standMerken(dP);
  dP.showModal();
  if (!p && !istTouch()) $("#p-name").focus();
}

dP.addEventListener("close", () => {
  if (dP.returnValue !== "gespeichert" && !bearbeitetesProjekt) nachAnlegen.projekt = null;
  dP._stand = null;
});
speichernMit(dP, async () => {
  const p = bearbeitetesProjekt;
  const nachher = nachAnlegen.projekt;
  const daten = {
    name: $("#p-name").value.trim(),
    beschreibung: leer($("#p-beschreibung").value),
    abgeschlossen: $("#p-abgeschlossen").checked,
    zustaendig: $("#p-zustaendig").value || null,
    in_planung: $("#p-planung").checked,
  };
  const { data, error } = p
    ? await sb.from("projekte").update(daten).eq("id", p.id)
    : await sb.from("projekte").insert(daten).select("id").single();
  if (error) { console.error(error); return meldung("Speichern hat nicht geklappt. Bitte noch einmal versuchen.", true); }
  const neueId = p ? null : data.id;
  if (neueId && !nachher) { S.projektOffen = neueId; wechsleSeite("projekte"); }
  await neuLadenUndZeichnen();
  if (dP.open && bearbeitetesProjekt === p) dP.close("gespeichert");
  if (neueId && nachher) { nachAnlegen.projekt = null; nachher(neueId); }  // aus einer Auswahlliste angelegt: dort auswählen
  meldung(p ? "Projekt gespeichert." : "Projekt angelegt.");
});

$("#p-loeschen").addEventListener("click", async () => {
  const p = bearbeitetesProjekt;
  if (!p) return;
  if (!confirm(`Das Projekt „${p.name}“ löschen? Seine Termine und Aufgaben bleiben erhalten, gehören dann aber zu keinem Projekt mehr.`)) return;
  const { error } = await sb.from("projekte").delete().eq("id", p.id);
  if (error) return meldung("Löschen hat nicht geklappt.", true);
  dP.close();
  S.projektOffen = null;
  meldung("Projekt gelöscht.");
  await neuLadenUndZeichnen();
});

// ------------------------------------------------------------------
//  Duplizieren
// ------------------------------------------------------------------
const aufzaehlung = (teile) =>
  teile.length <= 1 ? teile.join("") : teile.slice(0, -1).join(", ") + " und " + teile[teile.length - 1];

// --- Termin: fragt nach dem neuen Datum ---
const dDT = $("#dialog-dupl-termin");
let duplQuelle = null;

function dtGanztagsUmschalten() {
  $("#dt-zeiten").hidden = $("#dt-ganztags").checked;
}
$("#dt-ganztags").addEventListener("change", dtGanztagsUmschalten);
$("#dt-start").addEventListener("change", () => {
  const s = $("#dt-start").value;
  if (s && !$("#dt-ende").value) {
    const [hh, mm] = s.split(":").map(Number);
    if (hh + 2 < 24) $("#dt-ende").value = `${pad(hh + 2)}:${pad(mm)}`;
  }
});

function oeffneTerminDuplizieren(t) {
  if (!t) return;
  duplQuelle = t;
  // Vorschlag: eine Woche später, aber nicht in der Vergangenheit
  let vorschlag = t.datum ? plusTage(t.datum, 7) : heute();
  while (vorschlag < heute()) vorschlag = plusTage(vorschlag, 7);
  const n = unterpunkteVon(t.id).length;
  const teile = [
    t.ort ? "Ort" : null,
    t.beschreibung ? "Beschreibung" : null,
    t.projekt_id ? "Projekt" : null,
    n ? `${n} Aufgabe${n === 1 ? "" : "n"}` : null,
  ].filter(Boolean);
  $("#dt-info").textContent = teile.length
    ? `„${t.titel}“ wird mit ${aufzaehlung(teile)} kopiert.`
    : `„${t.titel}“ wird kopiert.`;
  dtAufgaben = n;
  $("#dt-datum").value = vorschlag;
  $("#dt-ohne-datum").checked = false;
  $("#dt-ohne-datum-zeile").hidden = !!t.extern;
  projektOptionen($("#dt-projekt"), t.projekt_id);
  $("#dt-ganztags").checked = !t.start_zeit;
  $("#dt-start").value = uhr(t.start_zeit);
  $("#dt-ende").value = uhr(t.end_zeit);
  dtGanztagsUmschalten();
  dtOhneDatumUmschalten();
  dDT.returnValue = "";
  dDT.showModal();
}

let dtAufgaben = 0;
function dtOhneDatumUmschalten() {
  const ohne = $("#dt-ohne-datum").checked;
  $("#dt-datum").required = !ohne;
  $("#dt-datum").hidden = ohne;
  $('label[for="dt-datum"]').hidden = ohne;
  $("#dt-zeit-felder").hidden = ohne;
  $("#dt-hinweis").textContent = [
    dtAufgaben ? `Die Aufgaben sind danach wieder offen. ${ohne ? "Sie haben vorerst kein Datum; ihre Fristen richten sich nach dem Termin, sobald er eins bekommt." : "Ihre Fristen verschieben sich mit dem Datum."}` : "",
    ohne ? "Ohne Datum steht der Termin nur beim Projekt unter „In Planung“." : "",
  ].filter(Boolean).join(" ");
}
$("#dt-ohne-datum").addEventListener("change", dtOhneDatumUmschalten);

speichernMit(dDT, async () => {
  const quelle = duplQuelle;
  if (!quelle) return;
  const ohne = $("#dt-ohne-datum").checked && !quelle.extern;
  const projekt = $("#dt-projekt").value || null;
  if (ohne && !projekt) { meldung("Termine ohne Datum gehören zu einem Projekt. Bitte wähle ein Projekt aus.", true); return; }
  const ganz = $("#dt-ganztags").checked;
  const start = ohne || ganz ? null : $("#dt-start").value || null;
  const ende = start ? $("#dt-ende").value || null : null;
  if (!quelle.bis_datum && endeVorBeginn(start, ende)) return meldung("Das Ende liegt vor dem Beginn.", true);
  const datum = ohne ? null : $("#dt-datum").value;
  const { data: neuId, error } = await sb.rpc("termin_duplizieren", {
    quelle: quelle.id,
    neues_datum: datum,
    neue_start_zeit: start,
    neue_end_zeit: ende,
  });
  if (error) { console.error(error); return meldung("Duplizieren hat nicht geklappt.", true); }
  let projektFehlt = false;
  if (neuId && projekt !== (quelle.projekt_id || null)) {
    const { error: e2 } = await sb.from("termine").update({ projekt_id: projekt }).eq("id", neuId);
    if (e2) { console.error(e2); projektFehlt = true; }
  }
  if (datum && datum >= heute() && S.zeitraum !== "kommend") $('[data-zeitraum="kommend"]').click();
  await neuLadenUndZeichnen();
  dDT.close("gespeichert");
  if (projektFehlt) meldung("Termin dupliziert, aber das Projekt konnte nicht geändert werden.", true);
  else meldung(ohne ? `Termin dupliziert – in Planung bei „${projektVon(projekt)?.name || "Projekt"}“.` : `Termin dupliziert: ${langesDatum(datum)}.`);
});

// --- Projekt: fragt nach Name und neuem Startdatum ---
const dDP = $("#dialog-dupl-projekt");
let duplProjekt = null;
let duplAnker = null; // frühestes Datum im Projekt

function oeffneProjektDuplizieren(p) {
  if (!p) return;
  duplProjekt = p;
  const z = projektZahlen(p);
  const termineDaten = z.termine.map((t) => t.datum).filter(Boolean).sort();
  const fristen = z.aufgaben.map((a) => a.faellig).filter(Boolean).sort();
  duplAnker = termineDaten[0] || fristen[0] || null;

  const weitere = z.aufgaben.filter((a) => !a.termin_id || !z.termine.some((t) => t.id === a.termin_id)).length;
  const punkte = z.aufgaben.length - weitere;
  const teile = [
    z.termine.length ? `${z.termine.length} Termin${z.termine.length === 1 ? "" : "e"}` : null,
    punkte ? `${punkte} Aufgabe${punkte === 1 ? "" : "n"}` : null,
    weitere ? `${weitere} Aufgabe${weitere === 1 ? "" : "n"}` : null,
  ].filter(Boolean);
  $("#dp-info").textContent = teile.length
    ? `Kopiert werden ${aufzaehlung(teile)}. Alles ist danach wieder offen.`
    : "Das Projekt hat noch keine Termine oder Aufgaben – kopiert werden Name und Beschreibung.";

  // Jahreszahl im Namen hochzählen, sonst "(Kopie)"
  const jahr = p.name.match(/\b(20\d{2})\b/);
  $("#dp-name").value = jahr ? p.name.replace(jahr[1], String(Number(jahr[1]) + 1)) : `${p.name} (Kopie)`;

  $("#dp-datum-bereich").hidden = !duplAnker;
  $("#dp-datum-label").textContent = termineDaten[0] ? "Erster Termin im neuen Projekt" : "Erste Frist im neuen Projekt";
  $("#dp-datum").value = duplAnker ? plusJahr(duplAnker) : "";
  $("#dp-datum").required = !!duplAnker;
  dDP.returnValue = "";
  dDP.showModal();
}

speichernMit(dDP, async () => {
  if (!duplProjekt) return;
  const verschiebung = duplAnker ? tageZwischen(duplAnker, $("#dp-datum").value) : 0;
  const { data, error } = await sb.rpc("projekt_duplizieren", {
    quelle: duplProjekt.id,
    neuer_name: $("#dp-name").value.trim(),
    verschiebung_tage: verschiebung,
  });
  if (error) { console.error(error); return meldung("Duplizieren hat nicht geklappt.", true); }
  S.projektOffen = data;
  wechsleSeite("projekte");
  await neuLadenUndZeichnen();
  dDP.close("gespeichert");
  meldung("Projekt dupliziert.");
});

// --- Aufgabe: sofort kopieren und zum Anpassen öffnen ---
async function dupliziereAufgabe(a) {
  const { data, error } = await sb
    .from("aufgaben")
    .insert({
      titel: a.titel,
      beschreibung: a.beschreibung,
      zustaendig: a.zustaendig,
      zustaendig_extern: a.zustaendig_extern,
      faellig: a.faellig,
      faellig_zeit: a.faellig_zeit,
      termin_id: a.termin_id,
      projekt_id: a.projekt_id,
      status: "offen",
    })
    .select("id")
    .single();
  if (error) { console.error(error); return meldung("Duplizieren hat nicht geklappt.", true); }
  await neuLadenUndZeichnen();
  const kopie = S.aufgaben.find((x) => x.id === data.id);
  if (kopie) oeffneAufgabe(kopie);
  meldung("Kopie angelegt – du kannst sie jetzt anpassen.");
}

// ------------------------------------------------------------------
//  Mehr: Name, Kalender-Abo, Vorstandsliste
// ------------------------------------------------------------------
function zeichneMehr() {
  zeigeLetzteSicherung();
  $("#abo-erneuern-karte").hidden = !S.ich?.admin;
  // Hinweis zum Startbildschirm nur, solange die App im Browser läuft
  $("#installieren-karte").hidden = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
  if (document.activeElement !== $("#mein-name")) $("#mein-name").value = S.ich?.name || "";
  $("#vorstand-liste").innerHTML = S.profile
    .filter((p) => p.aktiv)
    .map((p) => `<li><strong>${esc(p.name ? p.name : "(noch ohne Namen)")}</strong></li>`)
    .join("");
}

const aboUrl = (token = S.aboToken) => `${cfg.supabaseUrl.replace(/\/$/, "")}/functions/v1/kalender?token=${token}`;

function zeichneAbo() {
  const ok = !!S.aboToken;
  $("#abo-webcal").href = ok ? aboUrl().replace(/^https?:/, "webcal:") : "#";
  $("#abo-kopieren").disabled = !ok;
  $("#teilen-kopieren").disabled = !S.aboTokenTeilen;
}

async function linkKopieren(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text; document.body.append(ta); ta.select();
    document.execCommand("copy"); ta.remove();
  }
  meldung("Link kopiert.");
}
$("#teilen-kopieren").addEventListener("click", () => linkKopieren(aboUrl(S.aboTokenTeilen)));

$("#abo-kopieren").addEventListener("click", async () => {
  const text = aboUrl();
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text; document.body.append(ta); ta.select();
    document.execCommand("copy"); ta.remove();
  }
  meldung("Link kopiert.");
});

$("#abo-erneuern").addEventListener("click", async () => {
  if (!confirm("Neuen Kalender-Link erzeugen? Alle bisherigen Abos hören dann auf zu funktionieren und müssen neu eingerichtet werden.")) return;
  const { data, error } = await sb.rpc("abo_token_erneuern", { welcher: 1 });
  if (error) return meldung("Das hat nicht geklappt.", true);
  S.aboToken = data;
  zeichneAbo();
  meldung("Neuer Link erzeugt. Bitte allen Bescheid geben.");
});

$("#form-name").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = $("#mein-name").value.trim();
  if (!name) return;
  const { error } = await sb.from("profiles").update({ name }).eq("id", S.userId);
  if (error) return meldung("Speichern hat nicht geklappt.", true);
  S.ich.name = name;
  const p = S.profile.find((x) => x.id === S.userId); if (p) p.name = name;
  namenCache.quelle = null;
  zeichneAlles();
  meldung("Vorname gespeichert.");
});

// ------------------------------------------------------------------
//  Datensicherung: herunterladen und wiederherstellen
// ------------------------------------------------------------------
const SICHERUNG_TABELLEN = ["projekte", "termine", "aufgaben", "schichten", "notizen", "rueckmeldungen", "schicht_eintraege"]; // Reihenfolge wegen Verknüpfungen

async function alleZeilen(tabelle) {
  const zeilen = [];
  for (let von = 0; ; von += 1000) {
    const abfrage = sb.from(tabelle).select("*");
    const { data, error } = await (tabelle === "rueckmeldungen" ? abfrage.order("termin_id").order("person") : abfrage.order("id"))
      .range(von, von + 999);
    if (error) throw error;
    zeilen.push(...data);
    if (data.length < 1000) return zeilen;
  }
}

function zeigeLetzteSicherung() {
  const el = $("#letzte-sicherung");
  const zuletzt = localStorage.getItem("vorstand-letzte-sicherung");
  if (!zuletzt) {
    el.textContent = "Auf diesem Gerät wurde noch nicht gesichert.";
    el.classList.remove("alt");
    return;
  }
  const tage = -tageBis(zuletzt.slice(0, 10));
  el.textContent = `Letzte Sicherung auf diesem Gerät: ${langesDatum(zuletzt.slice(0, 10))}` +
    (tage === 0 ? " (heute)" : tage === 1 ? " (gestern)" : ` (vor ${tage} Tagen)`);
  el.classList.toggle("alt", tage > 35);
}

$("#sichern").addEventListener("click", async (e) => {
  const knopf = e.currentTarget;
  knopf.disabled = true;
  try {
    const daten = {
      app: "vorstands-app",
      version: 1,
      exportiert_am: new Date().toISOString(),
      exportiert_von: S.ich?.name || S.ich?.email || null,
      profile: S.profile.map(({ id, name, email, aktiv }) => ({ id, name, email, aktiv })),
    };
    for (const t of SICHERUNG_TABELLEN) daten[t] = await alleZeilen(t);

    const name = `vorstand-sicherung-${heute()}.json`;
    const datei = new File([JSON.stringify(daten, null, 2)], name, { type: "application/json" });
    // Auf dem Handy über "Teilen" (z. B. in Dateien oder die Nextcloud-App), sonst normal herunterladen
    const handy = matchMedia("(pointer: coarse)").matches;
    if (handy && navigator.canShare?.({ files: [datei] })) {
      try {
        await navigator.share({ files: [datei], title: "Vorstand – Datensicherung" });
      } catch (err) {
        if (err.name === "AbortError") return; // abgebrochen
        throw err;
      }
    } else {
      const url = URL.createObjectURL(datei);
      const a = Object.assign(document.createElement("a"), { href: url, download: name });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    }
    localStorage.setItem("vorstand-letzte-sicherung", new Date().toISOString());
    zeigeLetzteSicherung();
    meldung(`Gesichert: ${daten.termine.length} Termine, ${daten.aufgaben.length} Aufgaben, ${daten.projekte.length} Projekte.`);
  } catch (err) {
    console.error(err);
    meldung("Die Sicherung hat nicht geklappt.", true);
  } finally {
    knopf.disabled = false;
  }
});

// Notizen, Zu-/Absagen und Schicht-Eintragungen: nur Fehlendes ergänzen. Die Datenbank erlaubt das
// jedem nur für die eigenen Einträge (und Namen ohne App); gibt zurück, wie viele fremde fehlen.
async function zusaetzeWiederherstellen(daten, terminIds, personen) {
  // Admins holen auch die Einträge der anderen zurück (Datenbankfunktion)
  if (S.ich?.admin) {
    const { notizen = [], rueckmeldungen = [], schicht_eintraege = [] } = daten;
    const { data, error } = await sb.rpc("sicherung_ergaenzen", { daten: { notizen, rueckmeldungen, schicht_eintraege } });
    if (!error) return data || 0;
    console.error(error);
  }
  const schichtIds = new Set(S.schichten.map((x) => x.id));
  const notizen = (daten.notizen || []).filter((n) => terminIds.has(n.termin_id) && !S.notizen.some((x) => x.id === n.id));
  const rueck = (daten.rueckmeldungen || []).filter((r) => terminIds.has(r.termin_id) && personen.has(r.person) &&
    !S.rueckmeldungen.some((x) => x.termin_id === r.termin_id && x.person === r.person));
  const eintraege = (daten.schicht_eintraege || []).filter((e) => schichtIds.has(e.schicht_id) && (!e.person || personen.has(e.person)) &&
    !S.schichtEintraege.some((x) => x.id === e.id || (e.person && x.schicht_id === e.schicht_id && x.person === e.person)));
  let fehlend = 0;
  const einfuegen = async (tabelle, zeile, erlaubt) => {
    const { error } = erlaubt ? await sb.from(tabelle).insert(zeile) : { error: "fremd" };
    if (error) { fehlend++; if (erlaubt) console.error(error); }
  };
  for (const { id, termin_id, text, von, created_at } of notizen) await einfuegen("notizen", { id, termin_id, text, von, created_at }, von === S.userId);
  for (const { termin_id, person, dabei } of rueck) await einfuegen("rueckmeldungen", { termin_id, person, dabei }, person === S.userId);
  for (const { id, schicht_id, person, name, created_at } of eintraege) await einfuegen("schicht_eintraege", { id, schicht_id, person, name, created_at }, !person || person === S.userId);
  return fehlend;
}

$("#sicherung-datei").addEventListener("change", async (e) => {
  const datei = e.target.files?.[0];
  e.target.value = "";
  if (!datei) return;
  let daten;
  try {
    daten = JSON.parse(await datei.text());
    if (daten.app !== "vorstands-app" || !Array.isArray(daten.termine)) throw new Error("falsches Format");
  } catch {
    return meldung("Das ist keine Sicherungsdatei dieser App.", true);
  }
  const wann = daten.exportiert_am ? langesDatum(daten.exportiert_am.slice(0, 10)) : "unbekannt";
  if (!confirm(
    `Sicherung vom ${wann} wiederherstellen?\n\n` +
    `${daten.termine.length} Termine, ${(daten.aufgaben || []).length} Aufgaben, ${(daten.projekte || []).length} Projekte.\n` +
    "Gelöschtes kommt zurück, Geändertes wird auf den Stand der Sicherung gesetzt. Neuere Einträge bleiben."
  )) return;

  try {
    // Verweise auf Personen, die es nicht mehr gibt, werden geleert
    const personen = new Set(S.profile.map((p) => p.id));
    const person = (id) => (id && personen.has(id) ? id : null);
    const projekte = (daten.projekte || []).map((p) => ({ ...p, zustaendig: person(p.zustaendig), erstellt_von: person(p.erstellt_von) }));
    const projektIds = new Set([...projekte.map((p) => p.id), ...S.projekte.map((p) => p.id)]);
    const termine = daten.termine.map((t) => ({
      ...t,
      erstellt_von: person(t.erstellt_von),
      projekt_id: t.projekt_id && projektIds.has(t.projekt_id) ? t.projekt_id : null,
    }));
    const terminIds = new Set([...termine.map((t) => t.id), ...S.termine.map((t) => t.id)]);
    for (const t of termine) {
      t.zustaendig = person(t.zustaendig);
      if (t.gehoert_zu && !terminIds.has(t.gehoert_zu)) t.gehoert_zu = null;
    }
    const aufgaben = (daten.aufgaben || []).map((a) => ({
      ...a,
      zustaendig: person(a.zustaendig),
      erstellt_von: person(a.erstellt_von),
      projekt_id: a.projekt_id && projektIds.has(a.projekt_id) ? a.projekt_id : null,
      termin_id: a.termin_id && terminIds.has(a.termin_id) ? a.termin_id : null,
    }));

    const schichten = (daten.schichten || []).filter((x) => terminIds.has(x.termin_id));
    for (const [tabelle, zeilen] of [["projekte", projekte], ["termine", termine], ["aufgaben", aufgaben], ["schichten", schichten]]) {
      for (let i = 0; i < zeilen.length; i += 500) {
        const { error } = await sb.from(tabelle).upsert(zeilen.slice(i, i + 500), { onConflict: "id" });
        if (error) throw error;
      }
    }
    await neuLadenUndZeichnen();
    const fehlend = await zusaetzeWiederherstellen(daten, terminIds, personen);
    await neuLadenUndZeichnen();
    if (fehlend) meldung(`Sicherung wiederhergestellt. ${fehlend === 1 ? "Ein Eintrag" : `${fehlend} Einträge`} von anderen (Notizen, Zu- und Absagen, Schichten) ließen sich nicht zurückholen; sie stehen weiter in der Datei.`, true);
    else meldung("Sicherung wiederhergestellt.");
  } catch (err) {
    console.error(err);
    meldung("Wiederherstellen hat nicht geklappt: " + (err.message || err), true);
  }
});

// Start: Falls niemand angemeldet ist, kommt sofort die Anmeldung
const { data: { session } } = await sb.auth.getSession();
if (!session) zeigeAnmeldung();
