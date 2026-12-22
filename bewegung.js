// ------------------------------------------------------------------
//  Bewegung und Rückmeldung im Stil von iOS
//  – Fenster als Sheets: von unten herein, am Kopf nach unten wegziehbar
//  – übereinanderliegende Fenster: das untere tritt zurück
//  – Dock: Markierung gleitet zum gewählten Bereich
//  – großer Seitentitel, der beim Scrollen in die Kopfzeile wandert
// ------------------------------------------------------------------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const wenigBewegung = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const istHandy = () => matchMedia("(max-width: 40rem)").matches;

// Safari zeigt :active auf dem iPhone nur, wenn irgendwo ein touchstart-Listener hängt
document.addEventListener("touchstart", () => {}, { passive: true });

// ---------- Übereinanderliegende Fenster ----------
const stapel = [];
function stapelZeichnen() {
  stapel.forEach((d, i) => d.classList.toggle("zurueck", i < stapel.length - 1));
}
const zeigen = HTMLDialogElement.prototype.showModal;
const schliessen = HTMLDialogElement.prototype.close;
// Ein Fenster, das gerade weggleitet, gilt für die App schon als geschlossen
const offenNativ = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "open");
Object.defineProperty(HTMLDialogElement.prototype, "open", {
  configurable: true,
  get() { return offenNativ.get.call(this) && !this.classList.contains("schliesst"); },
  set(w) { offenNativ.set.call(this, w); },
});
const istOffen = (d) => offenNativ.get.call(d);
window.__oberstesFenster = () => stapel[stapel.length - 1] || null;
HTMLDialogElement.prototype.showModal = function () {
  this.style.translate = "";
  if (this.classList.contains("schliesst")) {          // wird gerade geschlossen: einfach wieder hereinholen
    clearTimeout(this._schliessTimer);
    this.classList.remove("schliesst");
  }
  if (!istOffen(this)) zeigen.call(this);
  if (!stapel.includes(this)) stapel.push(this);
  stapelZeichnen();
  window.__meldungPlatz?.();
};

// Schließen mit Bewegung: erst gleitet das Fenster weg, dann wird es wirklich geschlossen
// (dann erst kommt das close-Ereignis, an dem das Speichern hängt)
HTMLDialogElement.prototype.close = function (wert) {
  if (!istOffen(this)) return;
  const echt = () => {
    clearTimeout(this._schliessTimer);
    this.classList.remove("schliesst");
    if (istOffen(this)) wert === undefined ? schliessen.call(this) : schliessen.call(this, wert);
  };
  if (wenigBewegung() || this.classList.contains("schliesst")) return echt();
  const dauer = this._dauer || 360;
  this.style.setProperty("--schliess-dauer", `${dauer}ms`);
  this.style.translate = "";
  this.classList.add("schliesst");
  const i = stapel.indexOf(this);                      // das Fenster darunter kommt schon nach vorn
  if (i >= 0) stapel.splice(i, 1);
  this.classList.remove("zurueck");
  stapelZeichnen();
  window.__meldungPlatz?.();
  this._schliessTimer = setTimeout(echt, dauer);
};

// Formulare mit method="dialog" und die Esc-Taste schließen sonst ohne Bewegung
document.addEventListener("submit", (e) => {
  const f = e.target;
  if (!(f instanceof HTMLFormElement) || f.method !== "dialog") return;
  const d = f.closest("dialog");
  // Speichern läuft bei offenem Fenster (siehe speichernMit in app.js)
  if (d?._speichern && e.submitter?.value !== "abbrechen") { e.preventDefault(); d._speichern(e.submitter); return; }
  if (!d || wenigBewegung()) return;
  e.preventDefault();
  d.close(e.submitter?.value ?? "");
}, true);
document.addEventListener("cancel", (e) => {
  const d = e.target;
  if (!(d instanceof HTMLDialogElement)) return;
  e.preventDefault();
  if (window.__darfSchliessen?.(d) === false) return;
  d.close("abbrechen");
}, true);
document.addEventListener("close", (e) => {
  const d = e.target;
  if (!(d instanceof HTMLDialogElement)) return;
  const i = stapel.indexOf(d);
  if (i >= 0) stapel.splice(i, 1);
  d.classList.remove("zurueck");
  stapelZeichnen();
  window.__meldungPlatz?.();
}, true);

// ---------- Sheet am Kopf nach unten ziehen ----------
// Folgt dem Finger 1:1; beim Loslassen entscheidet die Schwung-Projektion (wie bei Apple),
// ob das Fenster zurückfedert oder geschlossen wird.
const projiziere = (v, rate = 0.998) => (v / 1000) * rate / (1 - rate);   // v in px/s
const gummiband = (weg, groesse, k = 0.55) => (weg * groesse * k) / (groesse + k * Math.abs(weg));

let zug = null;
document.addEventListener("pointerdown", (e) => {
  const kopf = e.target.closest("dialog .dialog-kopf");
  if (!kopf || !istHandy() || e.target.closest("button, input, select, textarea, a")) return;
  const d = kopf.closest("dialog");
  zug = { d, start: e.clientY, verlauf: [{ y: e.clientY, t: e.timeStamp }], id: e.pointerId, bewegt: false };
  kopf.setPointerCapture(e.pointerId);
});
document.addEventListener("pointermove", (e) => {
  if (!zug || e.pointerId !== zug.id) return;
  const dy = e.clientY - zug.start;
  if (!zug.bewegt && Math.abs(dy) < 8) return;          // kleine Schwelle, damit Antippen kein Ziehen wird
  if (!zug.bewegt) { zug.bewegt = true; zug.d.classList.add("wird-gezogen"); }
  const h = zug.d.offsetHeight;
  const y = dy >= 0 ? dy : gummiband(dy, h);              // nach oben: weicher Widerstand
  zug.d.style.translate = `0 ${y}px`;
  zug.verlauf.push({ y: e.clientY, t: e.timeStamp });
  if (zug.verlauf.length > 20) zug.verlauf.shift();
});
function zugEnde(e) {
  if (!zug || e.pointerId !== zug.id) return;
  const { d, start, verlauf, bewegt } = zug;
  zug = null;
  d.classList.remove("wird-gezogen");
  if (!bewegt) return;
  // Nur die letzten 100 ms vor dem Loslassen zählen: Wer anhält und dann loslässt, hat keinen Schwung
  const frisch = verlauf.filter((p) => e.timeStamp - p.t < 100);
  const a = frisch[0], b = frisch[frisch.length - 1];
  const v = a && b.t > a.t ? ((b.y - a.y) / (b.t - a.t)) * 1000 : 0;   // px/s
  const dy = e.clientY - start;
  const ziel = dy + projiziere(v);
  if (dy > 0 && ziel > d.offsetHeight * 0.35) {
    // Schließen: wie das X; die CSS-Übergänge führen das Fenster vom aktuellen Punkt nach unten
    const x = d.querySelector("[data-schliessen]");
    // Das Fenster gleitet so schnell weiter, wie der Finger war
    const rest = Math.max(0, d.offsetHeight - dy);
    d._dauer = v > 0 ? Math.round(Math.min(360, Math.max(140, (rest / v) * 1600))) : 0;
    if (x) x.click(); else d.close("abbrechen");
    d._dauer = 0;
    d.style.translate = "";
  } else {
    d.style.translate = "";                                // federt zurück (Übergang in CSS)
  }
}
document.addEventListener("pointerup", zugEnde);
document.addEventListener("pointercancel", zugEnde);

// ---------- Gleitende Markierung: Dock und Umschalter (Kommende/Vergangene usw.) ----------
function gleitendeMarke(gruppe, klasse) {
  const marke = document.createElement("span");
  marke.className = klasse;
  marke.setAttribute("aria-hidden", "true");
  gruppe.prepend(marke);
  let erstesMal = true;
  const setzen = () => {
    const aktiv = $("button.aktiv", gruppe);
    if (!aktiv || !aktiv.offsetWidth) { marke.style.opacity = "0"; erstesMal = true; return; }
    if (erstesMal) marke.style.transition = "none";   // beim ersten Anzeigen nicht hereingleiten
    marke.style.opacity = "1";
    marke.style.width = `${aktiv.offsetWidth}px`;
    marke.style.height = `${aktiv.offsetHeight}px`;
    marke.style.transform = `translate(${aktiv.offsetLeft}px, ${aktiv.offsetTop}px)`;
    if (erstesMal) { marke.offsetWidth; marke.style.transition = ""; erstesMal = false; }
  };
  new MutationObserver(setzen).observe(gruppe, { subtree: true, attributes: true, attributeFilter: ["class"] });
  new ResizeObserver(setzen).observe(gruppe);
  setzen();
}
const dock = $(".leiste .dock");
if (dock) gleitendeMarke(dock, "dock-marke");
for (const u of $$(".umschalter")) gleitendeMarke(u, "umschalter-marke");

// ---------- Großer Seitentitel ----------
const NAMEN = { termine: "Termine", aufgaben: "Aufgaben", projekte: "Projekte", mehr: "Mehr" };
const kopf = $(".kopf");
const kopfTitel = document.createElement("span");
kopfTitel.className = "kopf-titel";
kopf?.append(kopfTitel);
const beobachter = new IntersectionObserver((eintraege) => {
  for (const e of eintraege) {
    if (e.target.closest(".seite")?.hidden) continue;
    kopf.classList.toggle("eingeklappt", !e.isIntersecting);
  }
}, { rootMargin: "-56px 0px 0px 0px" });
for (const [id, name] of Object.entries(NAMEN)) {
  const seite = $("#seite-" + id);
  if (!seite) continue;
  const t = document.createElement("div");
  t.className = "seiten-kopf";
  t.innerHTML = `<span class="seiten-marke">Vorstand Grüne BK</span><h1 class="seiten-titel">${name}</h1>`;
  seite.prepend(t);
  beobachter.observe(t.querySelector(".seiten-titel"));
}
const titelSetzen = () => {
  const offen = Object.keys(NAMEN).find((id) => !$("#seite-" + id)?.hidden);
  kopfTitel.textContent = offen ? NAMEN[offen] : "Archiv";
  kopf.classList.toggle("ohne-grossen-titel", !offen);
  const t = offen && $(`#seite-${offen} .seiten-titel`);
  kopf.classList.toggle("eingeklappt", !!t && t.getBoundingClientRect().bottom < 56);
  window.__zurueckSetzen?.();
};
for (const s of $$(".seite")) new MutationObserver(titelSetzen).observe(s, { attributes: true, attributeFilter: ["hidden"] });
titelSetzen();
// Tippen auf die Kopfzeile scrollt nach oben (wie die Statusleiste bei iOS)
kopf?.addEventListener("click", (e) => {
  if (e.target.closest(".kopf-zurueck")) return;
  window.scrollTo({ top: 0, behavior: wenigBewegung() ? "auto" : "smooth" });
});

// ---------- Zurück oben links in der Kopfzeile (wie bei iOS) ----------
// Zeigt sich, sobald eine Unterseite offen ist (Projekt, Projekt-Archiv, Text-Archiv)
const zurueck = document.createElement("button");
zurueck.type = "button";
zurueck.className = "kopf-zurueck";
kopf?.prepend(zurueck);
const zurueckZiel = () =>
  $("#seite-projekte:not([hidden]) #projekt-detail:not([hidden]) [data-aktion='projekte-zurueck']") ||
  $("#seite-projekte:not([hidden]) #projekt-archiv:not([hidden]) [data-aktion='projekte-zurueck']") ||
  $("#seite-archiv:not([hidden]) #archiv-zurueck");
function zurueckSetzen() {
  const ziel = zurueckZiel();
  kopf.classList.toggle("mit-zurueck", !!ziel);
  // Wie bei iOS: links steht, wohin es zurückgeht – kurz gehalten
  if (ziel) zurueck.innerHTML = ziel.innerHTML.replace("Alle Projekte", "Projekte");
  const detailTitel = $("#seite-projekte:not([hidden]) #projekt-detail:not([hidden]) .projekt-kopf h2");
  if (detailTitel) kopfTitel.textContent = detailTitel.textContent.trim();
  else if ($("#seite-projekte:not([hidden]) #projekt-archiv:not([hidden])")) kopfTitel.textContent = "Projekt-Archiv";
  else {
    const offen = Object.keys(NAMEN).find((id) => !$("#seite-" + id)?.hidden);
    kopfTitel.textContent = offen ? NAMEN[offen] : "Archiv";
  }
  unterseiteScroll();
}
window.__zurueckSetzen = zurueckSetzen;
// Auf Unterseiten: Kopfzeile wird beim Scrollen durchscheinend, der Titel erscheint erst,
// wenn der große Titel im Inhalt aus dem Bild ist
function unterseiteScroll() {
  if (!kopf.classList.contains("mit-zurueck")) { kopf.classList.remove("titel-zeigen"); return; }
  kopf.classList.toggle("eingeklappt", window.scrollY > 8);
  kopf.classList.toggle("titel-zeigen", window.scrollY > 110);
}
window.addEventListener("scroll", unterseiteScroll, { passive: true });
zurueck.addEventListener("click", () => zurueckZiel()?.click());
new MutationObserver(() => requestAnimationFrame(zurueckSetzen))
  .observe($(".inhalt"), { subtree: true, childList: true, attributes: true, attributeFilter: ["hidden"] });

// Erneutes Tippen auf den aktiven Bereich im Dock führt zurück zur Übersicht (wie bei iOS)
dock?.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (b?.classList.contains("aktiv")) zurueckZiel()?.click();
}, true);

// ---------- Zurück-Taste (Android, Browser, Wischen vom Rand) ----------
// Solange ein Fenster oder eine Unterseite offen ist, liegt ein zusätzlicher Eintrag im Verlauf.
// „Zurück“ verbraucht ihn und schließt die oberste Ebene, statt die App zu verlassen.
const ebeneOffen = () => stapel.length > 0 || !!zurueckZiel();
let verlaufTimer, eigenesZurueck = false;
function verlaufAbgleichen() {
  clearTimeout(verlaufTimer);
  verlaufTimer = setTimeout(() => {
    if (eigenesZurueck) return;
    const eintrag = !!history.state?.ebene;
    if (ebeneOffen() && !eintrag) history.pushState({ ebene: true }, "");
    else if (!ebeneOffen() && eintrag) { eigenesZurueck = true; history.back(); }
  }, 60);
}
if ("scrollRestoration" in history) history.scrollRestoration = "manual";
if (history.state?.ebene) history.replaceState(null, "");       // nach dem Neuladen ist nichts mehr offen
window.addEventListener("popstate", () => {
  if (eigenesZurueck) { eigenesZurueck = false; return verlaufAbgleichen(); }
  if (!history.state?.ebene) {
    const d = stapel[stapel.length - 1];
    if (!d) zurueckZiel()?.click();
    else if (window.__darfSchliessen?.(d) !== false) d.close("abbrechen");
  }
  verlaufAbgleichen();
});
new MutationObserver(verlaufAbgleichen).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["open", "hidden", "class"] });
