"use strict";
/* Bayazit Einkauf – Einkaufsliste mit Angeboten */

const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const load = (k, d) => { try{ const v = JSON.parse(localStorage.getItem("einkauf." + k)); return v ?? d; }catch(e){ return d; } };
const saveRoh = (k, v) => {
  const s = JSON.stringify(v);
  try{ localStorage.setItem("einkauf." + k, s); }
  catch(e){
    // Speicher voll: Zwischenspeicher der Angebote opfern, Liste und Vorrat gehen vor
    try{ localStorage.removeItem("einkauf.cache"); localStorage.setItem("einkauf." + k, s); }
    catch(e2){ if(typeof toast === "function") toast("⚠️ Konnte nicht gespeichert werden – Handy-Speicher voll?"); }
  }
};
// Änderungen an der Liste gehen zusätzlich an die Familienliste
const save = (k, v) => { saveRoh(k, v); if(k === "liste") setTimeout(fVergleiche, 0); };
const uid = () => Math.random().toString(36).slice(2, 10);

const TAGE = ["So.", "Mo.", "Di.", "Mi.", "Do.", "Fr.", "Sa."];
const EINHEITEN = ["Stück", "Pack", "g", "kg", "l"];
const pad = n => String(n).padStart(2, "0");
const isoDay = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const parseDay = s => { const [y,m,d] = String(s).split("-").map(Number); return new Date(y, (m||1)-1, d||1); };
const kurz = s => { const d = parseDay(s); return `${TAGE[d.getDay()]} ${pad(d.getDate())}.${pad(d.getMonth()+1)}.`; };
const datum = s => { const d = parseDay(s); return `${pad(d.getDate())}.${pad(d.getMonth()+1)}.${String(d.getFullYear()).slice(2)}`; };
const euro = n => (typeof n === "number" && isFinite(n)) ? n.toFixed(2).replace(".", ",") + " €" : "";
// Preis pro kg bzw. Liter: aus "grundpreis" oder aus "menge" (z. B. "500 g", "10 x 0,2 l") berechnet
function grundpreis(o){
  if(o.grundpreis) return String(o.grundpreis);
  if(typeof o.preis !== "number" || !o.menge) return "";
  const t = String(o.menge).toLowerCase().replace(/,/g, ".");
  const r = t.match(/^(?:(?:kasten\s+)?(\d+)\s*[x×]\s*)?(\d+(?:\.\d+)?)\s*(kg|g|ml|l)$/);
  if(!r) return "";
  const anz = r[1] ? Number(r[1]) : 1; let w = Number(r[2]) * anz; const e = r[3];
  if(!(w > 0)) return "";
  if(e === "g" || e === "ml") w /= 1000;
  return euro(o.preis / w) + (e === "g" || e === "kg" ? "/kg" : "/l");
}
// Vergleichspreis als Zahl mit Bezugsgröße, z. B. {wert: 11.58, je: "kg"} – null, wenn nicht berechenbar
function vergleich(o){
  if(o._vg !== undefined) return o._vg;
  const t = grundpreis(o).replace(/\s+/g, " ");
  const je = x => { x = x.toLowerCase(); return /^(wl|waschl)/.test(x) ? "wl" : x.startsWith("roll") ? "rolle" : x.startsWith("st") ? "stück" : x.startsWith("beutel") ? "beutel" : x; };
  let m = t.match(/(\d+(?:[.,]\d+)?)(?:\s*[-–]\s*\d+(?:[.,]\d+)?)?\s*€?\s*(?:\/|je)\s*(?:1\s*)?(kg|l|wl|waschladung\w*|rolle\w*|stück|stk|beutel)(?![a-zäöü])/i), r = null;
  if(m) r = {wert: Number(m[1].replace(",", ".")), je: je(m[2])};
  else if((m = t.match(/^1\s*(kg|l)\s*=\s*(\d+(?:[.,]\d+)?)/i))) r = {wert: Number(m[2].replace(",", ".")), je: je(m[1])};
  return (o._vg = r && r.wert > 0 ? r : null);
}
// Häufigste Bezugsgröße einer Gruppe von Angeboten (nur damit wird verglichen)
function bezug(offs){
  const z = {}; offs.forEach(o => { const v = vergleich(o); if(v) z[v.je] = (z[v.je] || 0) + 1; });
  return Object.keys(z).sort((a, b) => z[b] - z[a])[0] || null;
}
// Günstigstes zuerst: nach Kilo-/Literpreis; Angebote ohne Vergleichspreis danach nach Preis
function nachPreis(offs){
  const je = bezug(offs); const w = o => { const v = vergleich(o); return v && v.je === je ? v.wert : null; };
  return (a, b) => { const x = w(a), y = w(b); if(x !== null && y !== null) return x - y || a.preis - b.preis; if(x !== null) return -1; if(y !== null) return 1; return a.preis - b.preis; };
}
const guenstigstes = offs => offs.length ? offs.slice().sort(nachPreis(offs))[0] : null;
// Dauerpreise sind keine Angebote: sie gelten monatelang und stehen immer hinten
const istDauer = o => /^dauerpreis/i.test(o.hinweis || "") || /dauerpreis\)?$/i.test(o.hinweis || "") || (parseDay(o.bis) - parseDay(o.von)) / 86400000 > 35;
const heute = () => isoDay(new Date());
const tageBis = s => Math.round((parseDay(s) - parseDay(heute())) / 86400000);

let MAERKTE = [], PRODUKTE = [], KATS = [], ANGEBOTE = [], META = {};
let liste = load("liste", []);
if(!Array.isArray(liste)) liste = [];
let vorrat = load("vorrat", []);
if(!Array.isArray(vorrat)) vorrat = [];
let meineMaerkte = load("maerkte", null);
let offFilter = load("filter", "liste");
let openProd = null, editId = null;
let offSort = load("sort", "produkt"), offMarkt = load("omarkt", "alle");
let sucheA = "", sucheV = "";

const WUNSCH_URL = "https://ntfy.sh/kompassapps-einkauf-38fb2649f869a822";
let WUENSCHE = [];
const FALLBACK_KAT = {id:"sonst", name:"Sonstiges", emoji:"🛍️", farbe:"#f3f4f6"};

/* ---------- Daten laden ---------- */
async function getJSON(url){
  const r = await fetch(url + "?t=" + Date.now(), {cache:"no-store"});
  if(!r.ok) throw new Error(url);
  return r.json();
}
function setData(m, p, a){
  MAERKTE = Array.isArray(m.maerkte) ? m.maerkte.filter(x => x && x.id && x.name) : [];
  PRODUKTE = Array.isArray(p.produkte) ? p.produkte.filter(x => x && x.id && x.name) : [];
  KATS = Array.isArray(p.kategorien) && p.kategorien.length ? p.kategorien.filter(x => x && x.id && x.name) : [FALLBACK_KAT];
  if(!KATS.some(k => k.id === "sonst")) KATS.push(FALLBACK_KAT);
  ANGEBOTE = Array.isArray(a.angebote) ? a.angebote.filter(x => x && x.produkt && x.markt && x.von && x.bis && typeof x.preis === "number") : [];
}
async function init(){
  try{
    const [m, p, a] = await Promise.all([getJSON("data/maerkte.json"), getJSON("data/produkte.json"), getJSON("data/angebote.json")]);
    try{ const w = await getJSON("data/wuensche.json"); WUENSCHE = Array.isArray(w.wuensche) ? w.wuensche : []; }catch(e){}
    setData(m, p, a); META = {stand: a.stand, naechste: a.naechste_suche};
    // Nur laufende Angebote merken; den ganzen Verlauf hält der Offline-Speicher (sw.js) bereit
    try{ localStorage.setItem("einkauf.cache", JSON.stringify({m, p, a: {...a, angebote: ANGEBOTE.filter(o => o.bis >= heute())}})); }catch(e){}
  }catch(e){
    const c = load("cache", null);
    if(c){ setData(c.m, c.p, c.a); META = {stand: c.a.stand, naechste: c.a.naechste_suche, offline: true}; }
  }
  if(!Array.isArray(meineMaerkte)) meineMaerkte = MAERKTE.map(x => x.id);
  // ältere Einträge nachträglich erkennen
  liste.forEach(i => { if(!i.produktFest) i.produkt = erkenne(i.text + " " + (i.marke || ""), i.code, i.code && !i.katManuell ? i.kat : null); });
  save("liste", liste);
  vorrat.forEach(v => { if(!v.produktFest) v.produkt = erkenne(v.name + " " + (v.marke || ""), v.code, null) || v.produkt || null; });
  save("vorrat", vorrat);
  renderStand(); renderAll(); if(!checkFamilie() && !checkVorratImport()) checkImport(); fVerbinden(); fSenden(); nachladen(); offeneWuenscheNachsenden();
}
// Gescannte Einträge ohne Foto (z. B. aus der ersten Version) nachträglich ergänzen
async function nachladen(){
  const offen = liste.filter(i => i.code && ((!i.bild && !i.geprueft) || !i.katV3));
  const infos = {};
  for(let n = 0; n < offen.length; n += 6){
    const teil = offen.slice(n, n + 6);
    const res = await Promise.all(teil.map(i => offLaden(i.code)));
    teil.forEach((i, k) => infos[i.id] = res[k]);
  }
  for(const it of offen){
    it.geprueft = true; it.katV3 = true;
    const info = infos[it.id];
    if(!info) continue;
    const marke = String(info.brands || "").split(",")[0].trim().slice(0, 60);
    if(!it.marke && marke){
      it.marke = marke;
      if(it.text.toLowerCase().startsWith(marke.toLowerCase())) it.text = it.text.slice(marke.length).trim() || it.text;
    }
    const inhalt = String(info.quantity || "").trim();
    if(inhalt && !it.inhalt){ it.inhalt = inhalt.slice(0, 30); if(it.text.toLowerCase().includes(inhalt.toLowerCase())) it.text = it.text.replace(inhalt, "").trim() || it.text; }
    if(!it.bild) it.bild = safeImg(info.image_front_small_url) || "";
    if(!it.katManuell){ const k = katAusOFF(info.categories_tags); if(k) it.kat = k; else delete it.kat; }
    if(!it.produktFest) it.produkt = erkenne(it.text + " " + (it.marke || ""), it.code, it.katManuell ? null : (it.kat || null));
    }
  if(offen.length){ save("liste", liste); renderAll(); offeneWuenscheNachsenden(); }
}
async function offLaden(code){
  try{
    const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=product_name_de,product_name,generic_name_de,brands,quantity,image_front_small_url,categories_tags`);
    const j = await r.json();
    return (j && j.status === 1 && j.product) ? j.product : null;
  }catch(e){ return null; }
}
function renderStand(){
  if(!META.stand){ $("#stand").textContent = "Keine Angebotsdaten erreichbar."; return; }
  const d = new Date(META.stand);
  let t = `Angebote vom ${TAGE[d.getDay()]} ${pad(d.getDate())}.${pad(d.getMonth()+1)}., ${pad(d.getHours())}:${pad(d.getMinutes())} Uhr`;
  if(META.naechste) t += ` · nächste Suche ${kurz(META.naechste)}`;
  if(META.offline) t += " · offline";
  $("#stand").textContent = t;
}

/* ---------- Hilfen ---------- */
const markt = id => MAERKTE.find(m => m.id === id) || {id, name:id, farbe:"#64748b"};
const produkt = id => PRODUKTE.find(p => p.id === id);
const kat = id => KATS.find(k => k.id === id) || KATS.find(k => k.id === "sonst") || FALLBACK_KAT;
const safeColor = c => /^#[0-9a-fA-F]{3,8}$/.test(c || "") ? c : "#64748b";
const safeUrl = u => /^https:\/\//.test(u || "") ? u : null;
const safeImg = u => (typeof u === "string" && /^https:\/\/(images|static)\.openfoodfacts\.org\//.test(u)) ? u : null;
const itemKat = i => (i.katManuell && i.kat) || (i.produkt && produkt(i.produkt) && produkt(i.produkt).kategorie) || i.kat || "sonst";

function tile(i){
  const k = kat(itemKat(i)); const p = i.produkt ? produkt(i.produkt) : null;
  const img = safeImg(i.bild);
  if(img) return `<span class="tile" style="background:#fff"><img src="${esc(img)}" alt="" loading="lazy"></span>`;
  return `<span class="tile" style="background:${safeColor(k.farbe)}">${esc((p && p.emoji) || k.emoji || "🛍️")}</span>`;
}
function prodTile(p){
  const k = kat(p.kategorie);
  return `<span class="tile" style="background:${safeColor(k.farbe)}">${esc(p.emoji || k.emoji)}</span>`;
}
function mengeText(i){
  const m = Number(i.menge) || 1;
  if(i.einheit) return `${String(m).replace(".", ",")} ${i.einheit}`;
  return m > 1 ? `${m}×` : "";
}
function erkenne(text, code, katHinweis){
  if(code){ const pc = PRODUKTE.find(p => Array.isArray(p.codes) && p.codes.includes(String(code))); if(pc) return pc.id; }
  const t = " " + String(text).toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, " ").replace(/\s+/g, " ").trim() + " ";
  const woerter = t.trim().split(" ");
  let best = null, bestLen = 0;
  for(const p of PRODUKTE){
    // Bei gescannten Produkten passt nur ein Produkt aus demselben Bereich (Schoko-Banane ist kein Obst)
    if(katHinweis && p.kategorie && p.kategorie !== katHinweis) continue;
    for(const w0 of [p.name.toLowerCase(), ...(p.woerter || [])]){
      const w = String(w0).trim().toLowerCase(); if(!w) continue;
      let treffer;
      if(w.includes(" ")) treffer = t.includes(" " + w + " ");
      // Ganzes Wort, oder Ende eines zusammengesetzten Worts: „Alpenmilch“ = Milch, aber „Apfel-Zimt-Müsli“ ≠ Apfel
      else treffer = woerter.some(x => x === w || (w.length >= 4 && x.endsWith(w) && !x.endsWith("-" + w) ));
      if(treffer && w.length > bestLen){ best = p.id; bestLen = w.length; }
    }
  }
  return best;
}
function relevante(pid){
  const h = heute();
  const offs = ANGEBOTE.filter(o => o.produkt === pid && o.bis >= h && meineMaerkte.includes(o.markt));
  const rang = o => istDauer(o) ? 2 : o.von <= h ? 0 : 1, preis = nachPreis(offs);
  return offs.sort((a,b) => rang(a) - rang(b) || preis(a, b));
}
const echte = pid => relevante(pid).filter(o => !istDauer(o));
// Passt das Angebot zur gewünschten Marke? Ohne Marke – oder wenn das Produkt selbst die Marke ist – passt alles
// Bei Obst und Öl zählt die genannte Sorte: Wer „Bananen“ schreibt, will keine Orangen angezeigt bekommen
const SORTEN = {obst: ["apfel|äpfel", "banane", "clementine|mandarine", "orange", "traube"], oel: ["olivenöl", "rapsöl", "sonnenblumenöl"]};
function markePasst(o, i){
  if(SORTEN[i.produkt]){
    const text = String(i.text || i.name || "").toLowerCase(), t = titel(o).toLowerCase(), s = SORTEN[i.produkt].filter(x => x.split("|").some(w => text.includes(w)));
    if(s.length && !s.some(x => x.split("|").some(w => t.includes(w)))) return false;
  }
  const m = norm(i.marke); if(!m) return true;
  const p = i.produkt ? produkt(i.produkt) : null;
  if(p && ([p.name, ...(p.woerter || [])].some(w => norm(w).includes(m)) && norm(p.name).includes(m))) return true;
  const t = norm(titel(o)); return t.includes(m) || (!!o.marke && m.includes(norm(o.marke)));
}
// Angebote für einen Eintrag: gewünschte Marke zuerst, danach andere Marken
function relevanteFuer(i){
  if(!i.produkt) return [];
  const offs = relevante(i.produkt); if(!i.marke && !SORTEN[i.produkt]) return offs;
  const r = o => istDauer(o) ? 2 : markePasst(o, i) ? 0 : 1;
  return offs.map((o, n) => [o, n]).sort((a, b) => r(a[0]) - r(b[0]) || a[1] - b[1]).map(x => x[0]);
}
function wann(o){
  if(istDauer(o)) return {txt:"Dauerpreis", soon:false};
  if(o.von > heute()) return {txt:`ab ${kurz(o.von)}`, soon:true};
  const n = tageBis(o.bis);
  if(n === 0) return {txt:"nur noch heute", soon:false};
  if(n === 1) return {txt:"bis morgen", soon:false};
  return {txt:`bis ${kurz(o.bis)}`, soon:false};
}
const norm = s => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ß/g, "ss").trim();
const prodPasst = (p, q) => !q || [p.name, ...(p.woerter || [])].some(w => norm(w).includes(q));
const offPasst = (o, q) => !q || norm(titel(o)).includes(q);
const titel = o => (o.marke ? o.marke + " " : "") + o.artikel;
function toast(msg){ const t = $("#toast"); t.textContent = msg; t.classList.add("on"); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove("on"), 2300); }

/* ---------- Liste ---------- */
function addItem(text, extra = {}){
  text = String(text || "").trim().slice(0, 80);
  if(!text) return null;
  const dup = liste.find(i => !i.done && i.text.toLowerCase() === text.toLowerCase() && (i.marke || "") === (extra.marke || ""));
  if(dup){ dup.menge = (Number(dup.menge) || 1) + 1; save("liste", liste); renderAll(); toast(`${text}: jetzt ${mengeText(dup) || "2×"}`); return dup; }
  const it = {id: uid(), text, done:false, menge:1, einheit:"", marke:"", notiz:"", produkt: erkenne(text + " " + (extra.marke || ""), extra.code, extra.code ? extra.kat : null), ...extra};
  if(extra.produkt) it.produktFest = true;
  delete it.suche;
  liste.unshift(it);
  save("liste", liste); renderAll();
  if(!it.produkt) wunschSenden(it);
  return it;
}
function itemRow(i){
  let deal = "";
  if(!i.done && i.produkt){
    const o = relevanteFuer(i)[0];
    if(o){ const w = wann(o); const andere = !markePasst(o, i);
      deal = `<span class="deal ${istDauer(o) || andere ? "grau" : w.soon ? "soon" : ""}">${istDauer(o) ? "💶" : "🏷️"} ${esc(euro(o.preis))}${o.menge ? ` / ${esc(String(o.menge).slice(0, 18))}` : ""} · ${esc(markt(o.markt).name)} · ${esc(w.txt)}${andere ? ` · ${esc(o.marke ? String(o.marke).slice(0, 24) : i.marke ? "andere Marke" : "andere Sorte")}` : ""}</span>`; }
  }
  if(!i.done && !i.produkt){
    const st = wunschStatus(i);
    if(st === "offen" || st === "gesendet") deal = `<span class="deal soon">🔎 Angebote werden gesucht …</span>`;
    else if(st === "abgelehnt") deal = `<span class="deal grau">Keine Angebotssuche möglich – Namen genauer eintragen</span>`;
    else if(st === "erledigt") deal = `<span class="deal" style="background:var(--bg); color:var(--muted)">🔎 gerade kein Angebot – wird weiter beobachtet</span>`;
  }
  let vh = "";
  if(!i.done){
    const v = vorratZu(i);
    if(v){ const st = vStatus(v);
      if(st === "ok" || st === "zuviel") vh = `<span class="deal vh">🏠 Zu Hause: ${esc(vMenge(v))} – ${st === "zuviel" ? "mehr als genug" : "genug da"}</span>`;
      else vh = `<span class="deal vh low">🏠 Zu Hause: ${esc(vMenge(v))}${r1(v.soll) ? ` (mind. ${esc(zahl(v.soll))})` : ""}</span>`; }
  }
  const sub = [];
  if(i.marke) sub.push(`<span class="brand">${esc(i.marke)}</span>`);
  if(i.inhalt) sub.push(esc(i.inhalt));
  if(i.notiz) sub.push("📝 " + esc(i.notiz));
  if(familie && i.von && i.von !== familie.name) sub.push("👤 " + esc(i.von));
  const mt = mengeText(i);
  return `<li class="${i.done ? "done" : ""}" data-id="${esc(i.id)}">
    <button class="chk" data-a="toggle" aria-label="abhaken">${i.done ? "✓" : ""}</button>
    ${tile(i)}
    <div class="li-main"><div class="li-name">${i.prio && !i.done ? `<span class="prio-tag">❗</span>` : ""}${mt ? `<span class="qty">${esc(mt)}</span>` : ""}${esc(i.text)}</div>
      ${sub.length ? `<div class="li-sub">${sub.join(" · ")}</div>` : ""}<div class="hints">${deal}${vh}</div></div>
    ${i.done ? "" : `<button class="prio-b ${i.prio ? "on" : ""}" data-a="prio" aria-label="${i.prio ? "nicht mehr wichtig" : "als wichtig markieren"}" title="Wichtig">❗</button>`}
    <span class="go">›</span></li>`;
}
/* ---------- Aufklappbare Bereiche ---------- */
// Gemerkte Auswahl je Bereich; ohne Auswahl: Liste offen, Vorrat zugeklappt
let zuKlapp = load("zu", {}); if(!zuKlapp || typeof zuKlapp !== "object") zuKlapp = {};
const istZu = (key, standard) => key in zuKlapp ? !!zuKlapp[key] : standard;
function bereich(key, standard, kopf, n, info, listCls, rows, offenErzwingen){
  const zu = !offenErzwingen && istZu(key, standard);
  return `<div class="grp ${zu ? "zu" : ""}"><button class="grp-h klapp ${listCls.includes("prio") ? "prio-h" : ""}" data-zu="${esc(key)}" aria-expanded="${!zu}">
    <span class="chev">${zu ? "▸" : "▾"}</span>${kopf}${zu && info ? `<span class="zu-info">${info}</span>` : ""}<span class="n">${n}</span></button>
    ${zu ? "" : `<ul class="list ${listCls}">${rows}</ul>`}</div>`;
}
function alleKnoepfe(prefix, keys){
  if(keys.length < 2) return "";
  return `<div class="zu-row"><button data-alle="${prefix}" data-wert="0">▾ Alle aufklappen</button><button data-alle="${prefix}" data-wert="1">▸ Alle zuklappen</button></div>`;
}
function klappKlick(e, keysFn){
  const k = e.target.closest("button[data-zu]");
  if(k){ const key = k.dataset.zu; const std = key.startsWith("v:"); zuKlapp[key] = !istZu(key, std); save("zu", zuKlapp); renderAll(); return true; }
  const a = e.target.closest("button[data-alle]");
  if(a){ keysFn().forEach(key => zuKlapp[key] = a.dataset.wert === "1"); save("zu", zuKlapp); renderAll(); return true; }
  return false;
}
const vorschau = items => items.slice(0, 3).map(i => esc(String(i.text || i.name).slice(0, 18))).join(", ") + (items.length > 3 ? " …" : "");
let listKeys = [], vorratKeys = [];

function renderListe(){
  const offen = liste.filter(i => !i.done), fertig = liste.filter(i => i.done);
  let html = "";
  if(!liste.length){
    html = `<div class="card empty" style="margin-top:14px"><div class="big">🧺</div>Die Liste ist leer.<br>Tippe oben, was ihr braucht, oder scanne einen Barcode.</div>`;
  } else {
    // Wichtiges zuerst, danach nach Bereichen im Laden sortiert
    listKeys = [];
    const wichtig = offen.filter(i => i.prio);
    if(wichtig.length){ listKeys.push("l:prio"); html += bereich("l:prio", false, "❗ Wichtig", wichtig.length, vorschau(wichtig), "prio-list", wichtig.map(itemRow).join("")); }
    for(const k of KATS){
      const items = offen.filter(i => !i.prio && itemKat(i) === k.id);
      if(!items.length) continue;
      const key = "l:" + k.id; listKeys.push(key);
      const nDeal = items.filter(i => i.produkt && echte(i.produkt).length).length;
      html += bereich(key, false, `${esc(k.emoji)} ${esc(k.name)}`, items.length, vorschau(items) + (nDeal ? ` · 🏷️ ${nDeal}` : ""), "", items.map(itemRow).join(""));
    }
    const rest = offen.filter(i => !i.prio && !KATS.some(k => k.id === itemKat(i)));
    if(rest.length) html += `<div class="grp"><ul class="list">${rest.map(itemRow).join("")}</ul></div>`;
    if(fertig.length){ listKeys.push("l:wagen"); html += bereich("l:wagen", false, "✅ Im Wagen", fertig.length, vorschau(fertig), "", fertig.map(itemRow).join("")); }
    html = alleKnoepfe("l", listKeys) + html;
  }
  $("#list").innerHTML = html;
  const act = [];
  if(offen.length) act.push(`<button class="btn" id="btnShare">📤 Liste schicken</button>`);
  if(fertig.length) act.push(`<button class="btn ghost" id="btnClear">🧹 Erledigte löschen${vorrat.length ? " → Vorrat" : ""}</button>`);
  $("#listActions").innerHTML = act.join("");
  if($("#btnShare")) $("#btnShare").onclick = shareList;
  if($("#btnClear")) $("#btnClear").onclick = () => { const n = gekauftInVorrat(liste.filter(i => i.done)); liste = liste.filter(i => !i.done); save("liste", liste); renderAll(); if(n) toast(`🏠 Vorrat aktualisiert (${n} Produkt${n > 1 ? "e" : ""})`); };
  renderSugg(); renderStats();
}
$("#list").addEventListener("click", e => {
  if(klappKlick(e, () => listKeys)) return;
  const li = e.target.closest("li[data-id]"); if(!li) return;
  const it = liste.find(i => i.id === li.dataset.id); if(!it) return;
  if(e.target.closest("button[data-a=prio]")){
    it.prio = !it.prio; save("liste", liste); renderAll();
    toast(it.prio ? `❗ ${it.text} ist wichtig` : `${it.text}: nicht mehr wichtig`); return;
  }
  if(e.target.closest("button[data-a=toggle]")){
    it.done = !it.done; save("liste", liste); renderAll();
    if(it.done && navigator.vibrate) navigator.vibrate(15);
  } else openEdit(it.id);
});

function renderStats(){
  const offen = liste.filter(i => !i.done);
  const mitDeal = offen.filter(i => i.produkt && echte(i.produkt).length);
  let spar = 0;
  for(const i of mitDeal){ const o = relevanteFuer(i)[0]; if(o && markePasst(o, i) && typeof o.statt === "number" && o.statt > o.preis) spar += (o.statt - o.preis) * (i.einheit ? 1 : (Number(i.menge) || 1)); }
  const s = [`<span class="stat">🧺 <b>${offen.length}</b> auf der Liste</span>`];
  const nPrio = offen.filter(i => i.prio).length;
  if(nPrio) s.push(`<span class="stat">❗ <b>${nPrio}</b> wichtig</span>`);
  if(mitDeal.length) s.push(`<span class="stat">🏷️ <b>${mitDeal.length}</b> im Angebot</span>`);
  if(spar >= 0.5) s.push(`<span class="stat">💰 bis <b>${esc(euro(spar))}</b> sparen</span>`);
  $("#stats").innerHTML = s.join("");
}

function renderSugg(){
  const q = $("#newItem").value.trim().toLowerCase();
  const auf = new Set(liste.filter(i => !i.done).map(i => i.produkt).filter(Boolean));
  // Was zu Hause reicht, wird nicht vorgeschlagen; was im Vorrat fehlt, kommt zuerst
  const genug = new Set(vorrat.filter(v => v.produkt && ["ok", "zuviel"].includes(vStatus(v))).map(v => v.produkt));
  const fehlt = q ? [] : vorrat.filter(v => vKaufen(v) && !liste.some(i => !i.done && vorratZu(i) === v)).sort((a, b) => (b.prio ? 1 : 0) - (a.prio ? 1 : 0)).slice(0, 8);
  let vorschl;
  if(q) vorschl = PRODUKTE.filter(p => !auf.has(p.id) && (p.name.toLowerCase().includes(q) || (p.woerter||[]).some(w => w.startsWith(q)))).slice(0, 8);
  else vorschl = PRODUKTE.filter(p => !auf.has(p.id) && !genug.has(p.id) && !fehlt.some(v => v.produkt === p.id) && echte(p.id).length).slice(0, 10);
  $("#sugg").innerHTML = fehlt.map(v => `<button data-v="${esc(v.id)}" class="fehlt">${v.prio ? "❗" : "🔴"} ${esc(v.name)}${v.produkt && echte(v.produkt).length ? " 🏷️" : ""}</button>`).join("") + vorschl.map(p => { const hot = echte(p.id).length;
    return `<button data-p="${esc(p.id)}" class="${hot ? "hot" : ""}">${esc(p.emoji || "")} ${esc(p.name)}${hot ? " 🏷️" : ""}</button>`; }).join("");
}
$("#sugg").addEventListener("click", e => {
  const bv = e.target.closest("button[data-v]");
  if(bv){ const v = vorrat.find(x => x.id === bv.dataset.v); if(v && vorratAufListe(v)) toast(`✓ ${v.name}`); return; }
  const b = e.target.closest("button[data-p]"); if(!b) return;
  const p = produkt(b.dataset.p); if(!p) return;
  addItem(p.name, {produkt: p.id}); $("#newItem").value = ""; renderSugg(); toast(`✓ ${p.name}`);
});
$("#btnAdd").onclick = () => { addItem($("#newItem").value); $("#newItem").value = ""; $("#newItem").placeholder = "Was brauchst du?"; $("#newItem").focus(); renderSugg(); };
$("#newItem").addEventListener("keydown", e => { if(e.key === "Enter") $("#btnAdd").click(); });
$("#newItem").addEventListener("input", renderSugg);

/* ---------- Angebotssuche für neue Produkte anfragen ---------- */
function wunschStatus(it){
  const t = it.text.toLowerCase();
  const w = WUENSCHE.filter(x => (x.text || "").toLowerCase() === t || (it.code && x.code === it.code)).pop();
  if(w) return w.status || "offen";
  return it.angefragt ? "gesendet" : null;
}
async function wunschSenden(it, nochmal){
  const gesendet = load("gesendet", {});
  const key = it.text.toLowerCase() + "|" + (it.code || "");
  if(gesendet[key] && !nochmal){ it.angefragt = true; save("liste", liste); return; }
  try{
    await fetch(WUNSCH_URL, {method:"POST", body: JSON.stringify({t: it.text, b: it.marke || "", c: it.code || ""})});
    gesendet[key] = Date.now(); save("gesendet", gesendet);
    it.angefragt = true; save("liste", liste); renderListe();
    toast("🔎 Angebotssuche für „" + it.text.slice(0, 30) + "“ angefragt");
  }catch(e){ /* offline – beim nächsten Öffnen erneut */ }
}
function offeneWuenscheNachsenden(){
  liste.filter(i => !i.done && !i.produkt && !i.angefragt).slice(0, 40).forEach(i => wunschSenden(i));
}

/* ---------- Eintrag bearbeiten ---------- */
function openEdit(id){
  editId = id; renderEdit();
  if(!$("#editSheet").classList.contains("on")){ $("#editSheet").classList.add("on"); ebeneAuf("edit"); }
}
function closeEdit(vomZurueck){
  const it = liste.find(i => i.id === editId);
  if(it){
    const n = $("#edName"); if(n && n.value.trim()) it.text = n.value.trim().slice(0, 80);
    it.marke = ($("#edMarke")?.value || "").trim().slice(0, 60);
    it.notiz = ($("#edNotiz")?.value || "").trim().slice(0, 200);
    if(!it.produktFest) it.produkt = erkenne(it.text + " " + (it.marke || ""), it.code, it.code && !it.katManuell ? it.kat : null) || null;
    if(!it.produkt && !it.angefragt) setTimeout(() => wunschSenden(it), 0);
    save("liste", liste);
  }
  editId = null; $("#editSheet").classList.remove("on"); renderAll();
  if(vomZurueck !== true) ebeneZu();
}
function renderEdit(){
  const it = liste.find(i => i.id === editId); if(!it){ $("#editSheet").classList.remove("on"); return; }
  const offs = relevanteFuer(it).slice(0, 3);
  const ik = itemKat(it);
  $("#editBox").innerHTML = `<div class="grab"></div>
    <div class="ed-top">${tile(it)}<input id="edName" value="${esc(it.text)}" maxlength="80" aria-label="Name"></div>
    <button class="btn ${it.prio ? "prio-on" : "ghost"} small" id="edPrio" style="width:100%">${it.prio ? "❗ Wichtig – steht ganz oben" : "❗ Als wichtig markieren"}</button>
    <span class="lbl">Menge</span>
    <div class="stepper"><button data-s="-1" aria-label="weniger">−</button><span class="num" id="edNum">${esc(String(Number(it.menge) || 1).replace(".", ","))}</span><button data-s="1" aria-label="mehr">＋</button></div>
    <div class="units" style="margin-top:8px">${["", ...EINHEITEN].map(u => `<button data-u="${esc(u)}" class="${(it.einheit || "") === u ? "on" : ""}">${u ? esc(u) : "–"}</button>`).join("")}</div>
    <span class="lbl">Marke <span style="text-transform:none; font-weight:500">(leer = egal)</span></span>
    <input class="field" id="edMarke" value="${esc(it.marke || "")}" placeholder="z. B. Weihenstephan" maxlength="60">
    <span class="lbl">Notiz</span>
    <textarea class="field" id="edNotiz" maxlength="200" placeholder="z. B. laktosefrei, für den Kuchen am Sonntag">${esc(it.notiz || "")}</textarea>
    <span class="lbl">Bereich im Laden</span>
    <div class="kats">${KATS.map(k => `<button data-k="${esc(k.id)}" class="${ik === k.id ? "on" : ""}">${esc(k.emoji)} ${esc(k.name)}</button>`).join("")}</div>
    ${!it.produkt && wunschStatus(it) === "abgelehnt" ? `<div class="banner" style="border-width:1px; margin-top:14px; font-size:.9rem">Unter diesem Namen war keine Angebotssuche möglich. Trag oben einen genaueren Namen ein, z. B. „Haselnusscreme“ statt nur den Markt.</div>` : !it.produkt ? `<div class="banner" style="border-width:1px; margin-top:14px; font-size:.9rem">🔎 Für „${esc(it.text)}“ ist die Angebotssuche angefragt. Das Ergebnis kommt meist am selben Tag, danach wird es jede Woche automatisch mitgesucht.
      <div style="margin-top:8px"><button class="btn ghost small" id="edWunsch">Nochmal anfragen</button></div></div>` : ""}
    ${offs.length ? `<span class="lbl">🏷️ Angebote dafür</span><div class="ed-deals">${offs.map(o => offRow(o)).join("")}</div>` : ""}
    ${it.inhalt || it.code ? `<p class="note">${it.inhalt ? "Inhalt: " + esc(it.inhalt) : ""}${it.code ? ` · Barcode ${esc(it.code)}` : ""}</p>` : ""}
    <div class="ed-actions"><button class="btn danger" id="edDel">🗑️ Löschen</button><button class="btn" id="edOk">Fertig</button></div>`;
}
$("#editBox").addEventListener("click", e => {
  const it = liste.find(i => i.id === editId); if(!it) return;
  const s = e.target.closest("button[data-s]"), u = e.target.closest("button[data-u]"), k = e.target.closest("button[data-k]");
  if(s){
    const step = ["g"].includes(it.einheit) ? 100 : (["kg", "l"].includes(it.einheit) ? 0.5 : 1);
    it.menge = Math.max(step, Math.round(((Number(it.menge) || 1) + step * Number(s.dataset.s)) * 10) / 10);
    $("#edNum").textContent = String(it.menge).replace(".", ","); save("liste", liste);
  } else if(u){
    it.einheit = u.dataset.u;
    if(it.einheit === "g" && it.menge < 50) it.menge = 500;
    if(it.einheit !== "g" && it.menge >= 50) it.menge = 1;
    keepInputs(it); renderEdit(); save("liste", liste);
  } else if(k){
    it.kat = k.dataset.k; it.katManuell = true; keepInputs(it); renderEdit(); save("liste", liste);
  } else if(e.target.id === "edOk"){ closeEdit(); }
  else if(e.target.id === "edPrio"){ keepInputs(it); it.prio = !it.prio; save("liste", liste); renderEdit(); }
  else if(e.target.id === "edWunsch"){ keepInputs(it); wunschSenden(it, true); }
  else if(e.target.id === "edDel"){ liste = liste.filter(i => i !== it); save("liste", liste); editId = null; $("#editSheet").classList.remove("on"); renderAll(); ebeneZu(); toast("Gelöscht"); }
});
function keepInputs(it){
  const n = $("#edName"); if(n && n.value.trim()) it.text = n.value.trim().slice(0, 80);
  it.marke = ($("#edMarke")?.value || "").trim().slice(0, 60);
  it.notiz = ($("#edNotiz")?.value || "").trim().slice(0, 200);
}
$("#editSheet").addEventListener("click", e => { if(e.target.id === "editSheet") closeEdit(); });

/* ---------- Teilen ---------- */
function b64enc(str){ return btoa(unescape(encodeURIComponent(str))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
function b64dec(s){ s = s.replace(/-/g, "+").replace(/_/g, "/"); while(s.length % 4) s += "="; return decodeURIComponent(escape(atob(s))); }
async function shareList(){
  const offen = liste.filter(i => !i.done);
  const daten = offen.map(i => { const o = {t: i.text}; if((Number(i.menge) || 1) !== 1) o.m = i.menge; if(i.einheit) o.e = i.einheit; if(i.marke) o.b = i.marke; if(i.notiz) o.n = i.notiz; if(i.kat) o.k = i.kat; if(i.prio) o.p = 1; return o; });
  const link = location.origin + location.pathname + "#liste=" + b64enc(JSON.stringify(daten));
  const zeile = i => { const mt = mengeText(i); return (i.prio ? "❗ " : "• ") + (mt ? mt + " " : "") + i.text + (i.marke ? ` (${i.marke})` : "") + (i.notiz ? ` – ${i.notiz}` : ""); };
  const text = "🛒 Einkaufsliste\n" + offen.map(zeile).join("\n") + "\n\nIn der App übernehmen:\n" + link;
  if(navigator.share){
    try{ await navigator.share({title:"Einkaufsliste", text}); return; }catch(e){ if(e && e.name === "AbortError") return; }
  }
  try{ await navigator.clipboard.writeText(text); toast("Liste kopiert – jetzt z. B. in WhatsApp einfügen"); }
  catch(e){ window.open("https://wa.me/?text=" + encodeURIComponent(text), "_blank", "noopener"); }
}
function checkImport(){
  const m = location.hash.match(/^#liste=([A-Za-z0-9_-]{1,120000})$/);
  if(!m) return;
  let roh = null;
  try{ roh = JSON.parse(b64dec(m[1])); }catch(e){}
  history.replaceState(null, "", location.pathname);
  if(!Array.isArray(roh)){ toast("⚠️ Der Link ist unvollständig – bitte noch einmal schicken lassen"); return; }
  const items = roh.slice(0, 300).map(x => {
    if(typeof x === "string") x = {t: x};
    if(!x || typeof x.t !== "string" || !x.t.trim()) return null;
    const menge = Number(x.m); const einheit = EINHEITEN.includes(x.e) ? x.e : "";
    return {text: x.t.trim().slice(0, 80), menge: menge > 0 && menge < 100000 ? menge : 1, einheit,
      marke: typeof x.b === "string" ? x.b.slice(0, 60) : "", notiz: typeof x.n === "string" ? x.n.slice(0, 200) : "",
      kat: typeof x.k === "string" && KATS.some(k => k.id === x.k) ? x.k : undefined, prio: x.p === 1 || undefined};
  }).filter(Boolean);
  if(!items.length) return;
  $("#importBanner").innerHTML = `<div class="banner"><b>📥 Du hast eine Einkaufsliste bekommen</b> (${items.length} Einträge)<div class="note" style="margin:4px 0 10px">${items.slice(0, 8).map(i => esc(i.text)).join(", ")}${items.length > 8 ? " …" : ""}</div>
    <div class="row-actions" style="margin:0"><button class="btn" id="impYes">Übernehmen</button><button class="btn ghost" id="impNo">Nein danke</button></div></div>`;
  $("#impYes").onclick = () => {
    let n = 0;
    for(const x of items.reverse()){
      if(liste.some(i => !i.done && i.text.toLowerCase() === x.text.toLowerCase())) continue;
      const it = {id: uid(), done:false, ...x, produkt: erkenne(x.text)}; if(!it.kat) delete it.kat; if(!it.prio) delete it.prio;
      liste.unshift(it); n++;
    }
    save("liste", liste); $("#importBanner").innerHTML = ""; renderAll(); toast(`${n} Einträge übernommen`);
  };
  $("#impNo").onclick = () => { $("#importBanner").innerHTML = ""; };
}

/* ---------- Vorrat ---------- */
const VEINHEITEN = ["Stück", "Pack", "Dosen", "Gläser", "Flaschen", "Rollen", "kg", "l"];
let vorratFilter = "alle", vorratEditId = null, vSuche = "";
const r1 = n => Math.round((Number(n) || 0) * 10) / 10;
const zahl = n => String(r1(n)).replace(".", ",");
const vStep = v => ["kg", "l"].includes(v.einheit) ? 0.5 : 1;
const vKat = v => v.kat || (v.produkt && produkt(v.produkt) && produkt(v.produkt).kategorie) || "sonst";
const vMenge = v => `${zahl(v.bestand)}${v.einheit ? " " + v.einheit : ""}`;
function vStatus(v){
  const b = r1(v.bestand), s = r1(v.soll);
  if(s <= 0) return "ok";
  if(b < s) return "fehlt";
  if(b === s) return "knapp";
  if(b > 2 * s && b >= s + 2) return "zuviel";
  return "ok";
}
// Muss gekauft werden: fehlt – bei wichtigen Produkten schon, wenn es knapp ist
const vKaufen = v => vStatus(v) === "fehlt" || (v.prio && vStatus(v) === "knapp");
const V_TXT = {fehlt:"🔴 fehlt", knapp:"🟡 knapp", ok:"🟢 genug", zuviel:"🔵 zu viel"};
function vTile(v){
  const img = safeImg(v.bild);
  if(img) return `<span class="tile" style="background:#fff"><img src="${esc(img)}" alt="" loading="lazy"></span>`;
  const k = kat(vKat(v)); const p = v.produkt ? produkt(v.produkt) : null;
  return `<span class="tile" style="background:${safeColor(k.farbe)}">${esc((p && p.emoji) || k.emoji || "🛍️")}</span>`;
}
// Vorrats-Eintrag zu einem Listeneintrag: erst gleicher Name, sonst gleiches Produkt
function vorratZu(i){
  const t = norm(i.text);
  return vorrat.find(v => norm(v.name) === t) || (i.produkt && vorrat.find(v => v.produkt === i.produkt)) || null;
}
function vorratFinde(name, code, pid){
  const n = norm(name);
  if(code){ const c = vorrat.find(v => v.code === code); if(c) return c; }
  const g = vorrat.find(v => norm(v.name) === n); if(g) return g;
  if(pid){ const ps = vorrat.filter(v => v.produkt === pid); if(ps.length === 1) return ps[0]; }
  return null;
}
function vorratNeu(name, extra = {}){
  name = String(name || "").trim().slice(0, 80); if(!name) return null;
  const v = {id: uid(), name, bestand: 1, soll: 1, einheit: "", ...extra};
  v.produkt = v.produkt || erkenne(name + " " + (extra.marke || ""), extra.code, extra.code ? extra.kat : null) || null;
  vorrat.unshift(v); save("vorrat", vorrat);
  return v;
}
function vorratAufListe(v){
  if(liste.some(i => !i.done && vorratZu(i) === v)) return false;
  const fehlt = Math.max(1, Math.ceil(r1(v.soll) - r1(v.bestand)));
  const extra = {menge: ["kg", "l"].includes(v.einheit) ? 1 : fehlt};
  if(v.produkt) extra.produkt = v.produkt;
  if(v.code) extra.code = v.code;
  if(safeImg(v.bild)) extra.bild = v.bild;
  if(v.kat) extra.kat = v.kat;
  if(v.prio) extra.prio = true;
  addItem(v.name, extra);
  return true;
}
// delta < 0 = verbraucht. Fällt der Bestand dabei unter die Mindestmenge, kommt das Produkt auf die Liste.
function vorratAendern(v, delta){
  v.bestand = Math.max(0, r1(r1(v.bestand) + delta)); save("vorrat", vorrat);
  let msg = `${v.name}: ${vMenge(v)}`;
  if(delta < 0 && vKaufen(v) && vorratAufListe(v)) msg += " · 🛒 auf die Liste gesetzt";
  renderAll(); toast(msg);
}
function vDeal(v, st){
  const o = relevanteFuer(v).find(x => !istDauer(x)); if(!o) return "";
  const w = wann(o); const t = `${euro(o.preis)} · ${markt(o.markt).name} · ${w.txt}`;
  if(st === "fehlt" || st === "knapp") return `<span class="deal ${w.soon ? "soon" : ""}">🏷️ ${w.soon ? "Bald günstig" : "Jetzt kaufen"}: ${esc(t)}</span>`;
  return `<span class="deal grau">🏷️ Im Angebot (${esc(t)}), du hast aber genug</span>`;
}
function vRow(v){
  const st = vStatus(v);
  return `<li data-vid="${esc(v.id)}">
    ${vTile(v)}
    <div class="li-main"><div class="li-name">${v.prio ? `<span class="prio-tag">❗</span>` : ""}${esc(v.name)}</div>
      <div class="li-sub"><span class="vst ${st}">${V_TXT[st]}</span> ${esc(vMenge(v))}${r1(v.soll) > 0 ? ` · mind. ${esc(zahl(v.soll))}` : ""}${v.marke ? ` · <span class="brand">${esc(v.marke)}</span>` : ""}</div>
      ${vDeal(v, st)}</div>
    <div class="mini"><button data-a="minus" aria-label="eins verbraucht">−</button><span class="num">${esc(zahl(v.bestand))}</span><button data-a="plus" aria-label="eins dazu">＋</button></div></li>`;
}
function renderVorrat(){
  const z = {fehlt:0, knapp:0, ok:0, zuviel:0}; vorrat.forEach(v => z[vStatus(v)]++);
  if(z.fehlt) $("#vorratBadge").dataset.n = z.fehlt; else delete $("#vorratBadge").dataset.n;
  const nPrio = vorrat.filter(v => v.prio).length;
  const chips = [["alle", `Alle ${vorrat.length}`], ["prio", `❗ Wichtig ${nPrio}`], ["fehlt", `🔴 Fehlt ${z.fehlt}`], ["knapp", `🟡 Knapp ${z.knapp}`], ["zuviel", `🔵 Zu viel ${z.zuviel}`]];
  $("#vFilter").innerHTML = chips.map(([k, t]) => `<button data-vf="${k}" class="${vorratFilter === k ? "on" : ""}">${t}</button>`).join("");
  let items = vorrat;
  if(vorratFilter === "prio") items = items.filter(v => v.prio);
  if(vorratFilter === "fehlt") items = items.filter(v => vStatus(v) === "fehlt");
  if(vorratFilter === "knapp") items = items.filter(v => vStatus(v) === "knapp");
  if(vorratFilter === "zuviel") items = items.filter(v => vStatus(v) === "zuviel");
  const q = norm(vSuche); if(q) items = items.filter(v => norm(v.name).includes(q) || norm(v.marke).includes(q));
  // Gefilterte Ansichten sind kurz: dann alle Bereiche offen
  const gefiltert = vorratFilter !== "alle" || !!q;
  vorratKeys = [];
  let html = "";
  if(!vorrat.length){
    html = `<div class="card empty" style="margin-top:14px"><div class="big">🏠</div>Noch nichts im Vorrat.<br>Trag oben ein, was ihr zu Hause habt, oder scanne es beim Einräumen.<br><br><span class="note">Tipp: Fotos von Regal und Kühlschrank an Claude schicken. Du bekommst einen Link, der den ganzen Vorrat auf einmal einträgt.</span></div>`;
  } else {
    for(const k of [...KATS, FALLBACK_KAT].filter((k, n, a) => a.findIndex(x => x.id === k.id) === n)){
      const its = items.filter(v => vKat(v) === k.id); if(!its.length) continue;
      its.sort((a, b) => (b.prio ? 1 : 0) - (a.prio ? 1 : 0) || ["fehlt", "knapp", "ok", "zuviel"].indexOf(vStatus(a)) - ["fehlt", "knapp", "ok", "zuviel"].indexOf(vStatus(b)) || a.name.localeCompare(b.name, "de"));
      const key = "v:" + k.id; vorratKeys.push(key);
      const zf = its.filter(v => vStatus(v) === "fehlt").length, zk = its.filter(v => vStatus(v) === "knapp").length, zz = its.filter(v => vStatus(v) === "zuviel").length;
      const info = [zf ? `🔴 ${zf}` : "", zk ? `🟡 ${zk}` : "", zz ? `🔵 ${zz}` : ""].filter(Boolean).join(" · ") || "🟢 alles da";
      html += bereich(key, true, `${esc(k.emoji)} ${esc(k.name)}`, its.length, info, "vlist", its.map(vRow).join(""), gefiltert);
    }
    if(html && !gefiltert) html = alleKnoepfe("v", vorratKeys) + html;
    if(!html) html = `<div class="card empty" style="margin-top:14px"><div class="big">✅</div>${vorratFilter === "fehlt" ? "Es fehlt gerade nichts." : vorratFilter === "knapp" ? "Nichts ist knapp." : vorratFilter === "prio" ? "Noch nichts als wichtig markiert. Tippe auf ein Produkt und dann auf „❗ Wichtig“." : vorratFilter === "zuviel" ? "Von nichts zu viel da." : "Nichts gefunden."}</div>`;
  }
  $("#vList").innerHTML = html;
  const offenFehlt = vorrat.filter(v => vKaufen(v) && !liste.some(i => !i.done && vorratZu(i) === v));
  const act = [];
  if(offenFehlt.length) act.push(`<button class="btn" id="vAlleListe">🛒 Fehlendes auf die Liste (${offenFehlt.length})</button>`);
  if(vorrat.length) act.push(`<button class="btn ghost" id="vShare">📤 Vorrat schicken</button>`);
  $("#vActions").innerHTML = act.join("");
  if($("#vAlleListe")) $("#vAlleListe").onclick = () => { let n = 0; offenFehlt.forEach(v => { if(vorratAufListe(v)) n++; }); renderAll(); toast(`🛒 ${n} Produkte auf die Liste gesetzt`); };
  if($("#vShare")) $("#vShare").onclick = vorratSchicken;
}
$("#vFilter").addEventListener("click", e => { const b = e.target.closest("button[data-vf]"); if(!b) return; vorratFilter = b.dataset.vf; renderVorrat(); });
$("#vList").addEventListener("click", e => {
  if(klappKlick(e, () => vorratKeys)) return;
  const li = e.target.closest("li[data-vid]"); if(!li) return;
  const v = vorrat.find(x => x.id === li.dataset.vid); if(!v) return;
  const a = e.target.closest("button[data-a]");
  if(a) vorratAendern(v, (a.dataset.a === "plus" ? 1 : -1) * vStep(v));
  else openVorrat(v.id);
});
function vorratHinzu(){
  const name = $("#vNeu").value.trim(); if(!name) return;
  $("#vNeu").value = "";
  const da = vorratFinde(name, null, erkenne(name));
  if(da && norm(da.name) === norm(name)){ vorratAendern(da, vStep(da)); return; }
  const v = vorratNeu(name); renderAll(); if(v) openVorrat(v.id);
}
$("#vAdd").onclick = vorratHinzu;
$("#vNeu").addEventListener("keydown", e => { if(e.key === "Enter") vorratHinzu(); });
$("#vNeu").addEventListener("input", () => { vSuche = $("#vNeu").value; renderVorrat(); });
$("#vScanRein").onclick = () => startScan("einraeumen");
$("#vScanRaus").onclick = () => startScan("verbraucht");

/* Vorrat bearbeiten */
function openVorrat(id){
  vorratEditId = id; renderVorratEdit();
  if(!$("#vorratSheet").classList.contains("on")){ $("#vorratSheet").classList.add("on"); ebeneAuf("vorrat"); }
}
function vKeep(v){
  const n = $("#veName"); if(n && n.value.trim()) v.name = n.value.trim().slice(0, 80);
  const m = $("#veMarke"); if(m) v.marke = m.value.trim().slice(0, 60);
}
function closeVorrat(vomZurueck){
  const v = vorrat.find(x => x.id === vorratEditId);
  if(v){ vKeep(v); if(!v.produktFest) v.produkt = erkenne(v.name + " " + (v.marke || ""), v.code, null) || v.produkt || null; save("vorrat", vorrat); }
  vorratEditId = null; $("#vorratSheet").classList.remove("on"); renderAll();
  if(vomZurueck !== true) ebeneZu();
}
function renderVorratEdit(){
  const v = vorrat.find(x => x.id === vorratEditId); if(!v){ $("#vorratSheet").classList.remove("on"); return; }
  const offs = v.produkt ? relevante(v.produkt).slice(0, 3) : [];
  const st = vStatus(v);
  $("#vorratBox").innerHTML = `<div class="grab"></div>
    <div class="ed-top">${vTile(v)}<input id="veName" value="${esc(v.name)}" maxlength="80" aria-label="Name"></div>
    <div><span class="vst ${st}">${V_TXT[st]}</span></div>
    <button class="btn ${v.prio ? "prio-on" : "ghost"} small" id="vePrio" style="width:100%; margin-top:10px">${v.prio ? "❗ Wichtig – immer da haben" : "❗ Als wichtig markieren"}</button>
    ${v.prio ? `<p class="note">Wichtig: kommt schon auf die Liste, wenn das Letzte angebrochen ist (🟡 knapp), und steht dort ganz oben.</p>` : ""}
    <span class="lbl">Wie viel ist da?</span>
    <div class="stepper"><button data-b="-1" aria-label="weniger">−</button><span class="num">${esc(zahl(v.bestand))}</span><button data-b="1" aria-label="mehr">＋</button></div>
    <span class="lbl">Mindestens da haben <span style="text-transform:none; font-weight:500">(0 = egal)</span></span>
    <div class="stepper"><button data-m="-1" aria-label="weniger">−</button><span class="num">${esc(zahl(v.soll))}</span><button data-m="1" aria-label="mehr">＋</button></div>
    <p class="note">Fällt der Bestand darunter, schlägt die App das Produkt für die Liste vor. Mit „−“ in der Vorratsliste oder „Aufgebraucht“ scannen kommt es automatisch auf die Liste.</p>
    <span class="lbl">Einheit</span>
    <div class="units">${["", ...VEINHEITEN].map(u => `<button data-u="${esc(u)}" class="${(v.einheit || "") === u ? "on" : ""}">${u ? esc(u) : "–"}</button>`).join("")}</div>
    <span class="lbl">Marke</span>
    <input class="field" id="veMarke" value="${esc(v.marke || "")}" placeholder="z. B. Barilla" maxlength="60">
    <span class="lbl">Bereich</span>
    <div class="kats">${KATS.map(k => `<button data-k="${esc(k.id)}" class="${vKat(v) === k.id ? "on" : ""}">${esc(k.emoji)} ${esc(k.name)}</button>`).join("")}</div>
    ${offs.length ? `<span class="lbl">🏷️ Angebote dafür</span><div class="ed-deals">${offs.map(o => offRow(o)).join("")}</div>` : ""}
    ${v.code ? `<p class="note">Barcode ${esc(v.code)}</p>` : ""}
    <div class="ed-actions"><button class="btn danger" id="veDel">🗑️</button><button class="btn ghost" id="veListe">🛒 Auf die Liste</button><button class="btn" id="veOk">Fertig</button></div>`;
}
$("#vorratBox").addEventListener("click", e => {
  const v = vorrat.find(x => x.id === vorratEditId); if(!v) return;
  const b = e.target.closest("button[data-b]"), m = e.target.closest("button[data-m]"), u = e.target.closest("button[data-u]"), k = e.target.closest("button[data-k]");
  if(b){ vKeep(v); v.bestand = Math.max(0, r1(r1(v.bestand) + vStep(v) * Number(b.dataset.b))); }
  else if(m){ vKeep(v); v.soll = Math.max(0, r1(r1(v.soll) + vStep(v) * Number(m.dataset.m))); }
  else if(u){ vKeep(v); v.einheit = u.dataset.u; }
  else if(k){ vKeep(v); v.kat = k.dataset.k; }
  else if(e.target.id === "vePrio"){ vKeep(v); v.prio = !v.prio; }
  else if(e.target.id === "veOk"){ closeVorrat(); return; }
  else if(e.target.id === "veListe"){ vKeep(v); save("vorrat", vorrat); const ok = vorratAufListe(v); toast(ok ? `🛒 ${v.name} auf die Liste gesetzt` : `${v.name} steht schon auf der Liste`); renderVorratEdit(); return; }
  else if(e.target.id === "veDel"){ vorrat = vorrat.filter(x => x !== v); save("vorrat", vorrat); vorratEditId = null; $("#vorratSheet").classList.remove("on"); renderAll(); ebeneZu(); toast("Aus dem Vorrat gelöscht"); return; }
  else return;
  save("vorrat", vorrat); renderVorratEdit();
});
$("#vorratSheet").addEventListener("click", e => { if(e.target.id === "vorratSheet") closeVorrat(); });

/* Gekaufte Einträge in den Vorrat übernehmen */
function gekauftInVorrat(items){
  let n = 0;
  for(const i of items){
    const v = vorratZu(i); if(!v) continue;
    const m = Number(i.menge) || 1; let plus = 1;
    if(!i.einheit || ["Stück", "Pack"].includes(i.einheit)) plus = ["kg", "l"].includes(v.einheit) ? 1 : m;
    else if(i.einheit === v.einheit) plus = m;
    else if(i.einheit === "g" && v.einheit === "kg") plus = m / 1000;
    v.bestand = r1(r1(v.bestand) + plus); n++;
  }
  if(n) save("vorrat", vorrat);
  return n;
}

/* Scannen in den Vorrat */
function vorratScan(modus, d){
  const v = vorratFinde(d.name, d.code, erkenne(d.name + " " + (d.marke || ""), d.code, d.kat || null));
  if(modus === "verbraucht"){
    if(!v){ toast(`„${d.name.slice(0, 30)}“ ist nicht im Vorrat`); return; }
    if(d.code && !v.code){ v.code = d.code; }
    vorratAendern(v, -vStep(v)); return;
  }
  if(v){ if(d.code && !v.code) v.code = d.code; if(!v.bild && d.bild) v.bild = d.bild; vorratAendern(v, vStep(v)); return; }
  const neu = vorratNeu(d.name, {code: d.code, marke: d.marke, bild: d.bild, kat: d.kat});
  renderAll(); toast(`🏠 ${d.name.slice(0, 30)} im Vorrat eingetragen`);
  if(neu) setTimeout(() => openVorrat(neu.id), 350);
}

/* Vorrat teilen und übernehmen (Link #vorrat=…) */
async function teilen(title, text, kopiert){
  if(navigator.share){
    try{ await navigator.share({title, text}); return; }catch(e){ if(e && e.name === "AbortError") return; }
  }
  try{ await navigator.clipboard.writeText(text); toast(kopiert); }
  catch(e){ window.open("https://wa.me/?text=" + encodeURIComponent(text), "_blank", "noopener"); }
}
function vorratSchicken(){
  const daten = vorrat.map(v => { const o = {t: v.name, b: r1(v.bestand)}; if(r1(v.soll)) o.s = r1(v.soll); if(v.einheit) o.e = v.einheit; if(v.marke) o.m = v.marke; if(v.kat) o.k = v.kat; if(v.code) o.c = v.code; if(v.prio) o.p = 1; return o; });
  const link = location.origin + location.pathname + "#vorrat=" + b64enc(JSON.stringify(daten));
  const text = `🏠 Vorrat (${vorrat.length} Produkte)\n` + vorrat.map(v => `• ${v.name}: ${vMenge(v)}`).join("\n") + "\n\nIn der App übernehmen:\n" + link;
  teilen("Vorrat", text, "Vorrat kopiert – jetzt z. B. in WhatsApp einfügen");
}
function checkVorratImport(){
  const m = location.hash.match(/^#vorrat=([A-Za-z0-9_-]{1,120000})$/);
  if(!m) return false;
  let roh = null;
  try{ roh = JSON.parse(b64dec(m[1])); }catch(e){}
  history.replaceState(null, "", location.pathname);
  if(!Array.isArray(roh)){ toast("⚠️ Der Link ist unvollständig – bitte noch einmal schicken lassen"); return true; }
  const zahlOk = (x, max) => { const n = Number(x); return isFinite(n) && n >= 0 && n <= max ? r1(n) : null; };
  const items = roh.slice(0, 300).map(x => {
    if(!x || typeof x.t !== "string" || !x.t.trim()) return null;
    return {name: x.t.trim().slice(0, 80), bestand: zahlOk(x.b, 100000) ?? 1, soll: zahlOk(x.s, 1000),
      einheit: VEINHEITEN.includes(x.e) ? x.e : "", marke: typeof x.m === "string" ? x.m.slice(0, 60) : "",
      kat: typeof x.k === "string" && KATS.some(k => k.id === x.k) ? x.k : undefined,
      code: typeof x.c === "string" ? x.c.replace(/\D/g, "").slice(0, 14) : "", prio: x.p === 1};
  }).filter(Boolean);
  if(!items.length) return true;
  const alt = items.filter(x => vorratFinde(x.name, x.code, null)).length;
  show("vorrat");
  $("#vImportBanner").innerHTML = `<div class="banner"><b>📥 Vorrat übernehmen</b> (${items.length} Produkte${alt ? `, davon ${alt} schon da – Bestand wird aktualisiert` : ""})
    <div class="note" style="margin:4px 0 10px">${items.slice(0, 10).map(i => esc(i.name)).join(", ")}${items.length > 10 ? " …" : ""}</div>
    <div class="row-actions" style="margin:0"><button class="btn" id="vImpYes">Übernehmen</button><button class="btn ghost" id="vImpNo">Nein danke</button></div></div>`;
  $("#vImpYes").onclick = () => {
    for(const x of items.slice().reverse()){
      const v = vorratFinde(x.name, x.code, null);
      if(v){ v.bestand = x.bestand; if(x.soll !== null) v.soll = x.soll; if(x.einheit) v.einheit = x.einheit; if(x.kat) v.kat = x.kat; if(x.marke && !v.marke) v.marke = x.marke; if(x.code && !v.code) v.code = x.code; if(x.prio) v.prio = true; }
      else { const e = {bestand: x.bestand, soll: x.soll ?? 1, einheit: x.einheit}; if(x.marke) e.marke = x.marke; if(x.kat) e.kat = x.kat; if(x.code) e.code = x.code; if(x.prio) e.prio = true; vorratNeu(x.name, e); }
    }
    save("vorrat", vorrat); $("#vImportBanner").innerHTML = ""; renderAll(); toast(`🏠 ${items.length} Produkte im Vorrat`);
  };
  $("#vImpNo").onclick = () => { $("#vImportBanner").innerHTML = ""; };
  return true;
}

function vorratBadge(pid){
  const vs = vorrat.filter(v => v.produkt === pid); if(!vs.length) return "";
  const st = vs.map(vStatus);
  if(st.includes("fehlt")) return '<span class="vb fehlt">🏠 FEHLT</span>';
  if(st.every(x => x === "zuviel")) return '<span class="vb zuviel">🏠 ZU VIEL DA</span>';
  return '<span class="vb ok">🏠 GENUG DA</span>';
}

/* ---------- Angebote ---------- */
function mkBadge(m){
  const u = safeUrl(m.prospekt);
  return u ? `<a class="mk" href="${esc(u)}" target="_blank" rel="noopener" style="background:${safeColor(m.farbe)}" title="Prospekt von ${esc(m.name)} öffnen">${esc(m.name)}<small>Prospekt ↗</small></a>`
           : `<span class="mk" style="background:${safeColor(m.farbe)}">${esc(m.name)}</span>`;
}
function prospektLink(o, m){
  const u = safeUrl(o.link) || safeUrl(m.prospekt);
  if(!u && !o.seite) return "";
  const txt = o.seite ? `📄 Im Prospekt Seite ${esc(String(o.seite).slice(0, 10))}` : "📄 Zum Prospekt";
  return u ? `<a class="plink" href="${esc(u)}" target="_blank" rel="noopener">${txt} ↗</a>` : `<span class="plink">${txt}</span>`;
}
function renderProspekte(){
  $("#prospekte").innerHTML = MAERKTE.filter(m => meineMaerkte.includes(m.id) && safeUrl(m.prospekt))
    .map(m => `<a href="${esc(m.prospekt)}" target="_blank" rel="noopener"><span class="dot" style="background:${safeColor(m.farbe)}"></span>${esc(m.name)} ↗</a>`).join("");
}
function offRow(o, best){
  const w = wann(o); const m = markt(o.markt); const q = safeUrl(o.quelle);
  return `<div class="off ${best ? "best" : ""}">
    ${mkBadge(m)}
    <div class="off-main">${o.marke ? `<span class="brand">${esc(o.marke)}</span> ` : ""}${esc(o.artikel)}${o.menge ? ` <span class="note">· ${esc(o.menge)}</span>` : ""}
      ${prospektLink(o, m)}
      <div class="when ${w.soon ? "soon" : ""}">${esc(w.txt)}${o.hinweis ? " · " + esc(o.hinweis) : ""}${q ? ` · <a href="${esc(q)}" target="_blank" rel="noopener">Quelle</a>` : ""}</div></div>
    ${preisHtml(o, best)}</div>`;
}
function preisHtml(o, best){
  const pct = typeof o.statt === "number" && o.statt > o.preis ? Math.round((1 - o.preis / o.statt) * 100) : 0;
  return `<div class="price">${pct >= 5 ? `<span class="pct">−${pct} %</span><br>` : ""}${esc(euro(o.preis))}${o.statt ? `<s>${esc(euro(o.statt))}</s>` : ""}${grundpreis(o) ? `<span class="gp">${esc(grundpreis(o))}</span>` : ""}${best ? `<span class="tipp">★ günstigstes</span>` : ""}</div>`;
}
function renderAngebote(){
  document.querySelectorAll("#offFilter button").forEach(b => b.classList.toggle("on", b.dataset.f === offFilter));
  const aufListe = new Set(liste.filter(i => !i.done).map(i => i.produkt).filter(Boolean));
  document.querySelectorAll("#offSort button").forEach(b => b.classList.toggle("on", b.dataset.s === offSort));
  let prods = PRODUKTE.filter(p => relevante(p.id).length);
  if(offFilter === "liste") prods = prods.filter(p => aufListe.has(p.id));
  const q = norm(sucheA);
  const h = heute();
  const n0 = PRODUKTE.filter(p => aufListe.has(p.id) && echte(p.id).length).length;
  if(n0) $("#dealBadge").dataset.n = n0; else delete $("#dealBadge").dataset.n;
  $("#prospTitel").style.display = $("#prospekte").style.display = offSort === "markt" || offSort === "plan" ? "none" : "";
  $("#suchA").style.display = $("#offFilter").style.display = offSort === "plan" ? "none" : "";
  if(offSort === "plan"){ renderPlan(); return; }
  if(offSort === "markt"){ renderNachMarkt(prods, aufListe, q); return; }
  $("#mkPick").innerHTML = "";
  if(q) prods = prods.filter(p => prodPasst(p, q) || relevante(p.id).some(o => offPasst(o, q)));
  const jetzt = prods.filter(p => echte(p.id).some(o => o.von <= h));
  const bald = prods.filter(p => !jetzt.includes(p) && echte(p.id).length);
  const dauer = prods.filter(p => !echte(p.id).length);
  const card = p => {
    const offs = relevante(p.id); const best = guenstigstes(offs);
    return `<div class="card"><h3>${prodTile(p)}${esc(p.name)}<span class="badges">${aufListe.has(p.id) ? '<span class="onlist">AUF DER LISTE</span>' : ""}${vorratBadge(p.id)}</span></h3>
      ${offs.map(o => offRow(o, o === best && offs.length > 1)).join("")}</div>`;
  };
  let html = "";
  if(jetzt.length) html += `<div class="sec-title">🟢 Jetzt im Angebot</div>` + jetzt.map(card).join("");
  if(bald.length) html += `<div class="sec-title">🟠 Demnächst</div>` + bald.map(card).join("");
  if(dauer.length) html += `<div class="sec-title">💶 Dauerhaft günstig</div>` + dauer.map(card).join("");
  if(!html && q) html = `<div class="card empty"><div class="big">🔍</div>Nichts gefunden für „${esc(sucheA)}“.${offFilter === "liste" ? `<br><br><button class="btn ghost small" id="showAll">In allen Angeboten suchen</button>` : ""}</div>`;
  if(!html){
    html = offFilter === "liste"
      ? `<div class="card empty"><div class="big">🔎</div>Für deine Liste gibt es gerade keine Angebote.<br><br><button class="btn ghost small" id="showAll">Alle Angebote zeigen</button></div>`
      : `<div class="card empty"><div class="big">🔎</div>Gerade keine Angebote gefunden.</div>`;
  }
  $("#offers").innerHTML = html;
  if($("#showAll")) $("#showAll").onclick = () => { offFilter = "alle"; save("filter", offFilter); renderAngebote(); };
}
function renderNachMarkt(prods, aufListe, q){
  const h = heute();
  // alle passenden Angebote, je Geschäft
  const offs = [];
  for(const p of prods){
    const pp = prodPasst(p, q);
    for(const o of relevante(p.id)) if(pp || offPasst(o, q)) offs.push({o, p});
  }
  const proMarkt = {};
  offs.forEach(x => (proMarkt[x.o.markt] = proMarkt[x.o.markt] || []).push(x));
  const maerkte = MAERKTE.filter(m => proMarkt[m.id]);
  if(offMarkt !== "alle" && !MAERKTE.some(m => m.id === offMarkt)) offMarkt = "alle";
  $("#mkPick").innerHTML = `<button data-m="alle" class="${offMarkt === "alle" ? "on" : ""}" style="${offMarkt === "alle" ? "background:var(--btn)" : ""}">🏪 Alle <span class="n">${offs.length}</span></button>` +
    MAERKTE.filter(m => meineMaerkte.includes(m.id)).map(m => { const on = offMarkt === m.id; const n = (proMarkt[m.id] || []).length;
      return `<button data-m="${esc(m.id)}" class="${on ? "on" : ""}" style="${on ? `background:${safeColor(m.farbe)}` : ""}"><span class="dot" style="background:${on ? "#fff" : safeColor(m.farbe)}"></span>${esc(m.name)} <span class="n">${n}</span></button>`; }).join("");
  const katPos = id => { const i = KATS.findIndex(k => k.id === id); return i < 0 ? 99 : i; };
  const sortiere = a => a.sort((x, y) => katPos(x.p.kategorie) - katPos(y.p.kategorie) || x.p.name.localeCompare(y.p.name, "de") || nachPreis([x.o, y.o])(x.o, y.o));
  const zeile = ({o, p}) => { const w = wann(o); const m = markt(o.markt);
    return `<div class="off">${prodTile(p)}<div class="off-main"><b>${esc(p.name)}</b>${aufListe.has(p.id) ? ' <span class="qty">auf der Liste</span>' : ""}<br>${o.marke ? `<span class="brand">${esc(o.marke)}</span> ` : ""}${esc(o.artikel)}${o.menge ? ` <span class="note">· ${esc(o.menge)}</span>` : ""}
      ${prospektLink(o, m)}<div class="when ${w.soon ? "soon" : ""}">${esc(w.txt)}${o.hinweis ? " · " + esc(o.hinweis) : ""}</div></div>${preisHtml(o)}</div>`; };
  const zeige = offMarkt === "alle" ? maerkte : maerkte.filter(m => m.id === offMarkt);
  let html = zeige.map(m => {
    const alle = proMarkt[m.id]; const jetzt = sortiere(alle.filter(x => x.o.von <= h)); const bald = sortiere(alle.filter(x => x.o.von > h));
    const pu = safeUrl(m.prospekt);
    return `<div class="card"><div class="mkhead"><span class="mkname" style="background:${safeColor(m.farbe)}">${esc(m.name)}</span><span class="cnt">${alle.length} Angebot${alle.length === 1 ? "" : "e"}</span>${pu ? `<a href="${esc(pu)}" target="_blank" rel="noopener">Prospekt ↗</a>` : ""}</div>
      ${jetzt.map(zeile).join("")}${bald.length ? `<div class="subh">🟠 Demnächst</div>${bald.map(zeile).join("")}` : ""}</div>`;
  }).join("");
  if(!html){
    const wo = offMarkt === "alle" ? "" : ` bei ${esc(markt(offMarkt).name)}`;
    const was = q ? `für „${esc(sucheA)}“ ` : "";
    html = `<div class="card empty"><div class="big">🔎</div>${offFilter === "liste" ? `Für deine Liste ${was}gibt es${wo} gerade keine Angebote.<br><br><button class="btn ghost small" id="showAll">Alle Angebote zeigen</button>` : `Gerade keine Angebote ${was}${wo} gefunden.`}</div>`;
  }
  $("#offers").innerHTML = html;
  if($("#showAll")) $("#showAll").onclick = () => { offFilter = "alle"; save("filter", offFilter); renderAngebote(); };
}
$("#offSort").addEventListener("click", e => {
  const b = e.target.closest("button[data-s]"); if(!b) return;
  offSort = b.dataset.s; save("sort", offSort); renderAngebote();
});
$("#mkPick").addEventListener("click", e => {
  const b = e.target.closest("button[data-m]"); if(!b) return;
  offMarkt = b.dataset.m; save("omarkt", offMarkt); renderAngebote();
});
function suchFeld(boxId, setze){
  const box = $(boxId), inp = box.querySelector("input");
  inp.addEventListener("input", () => { box.classList.toggle("voll", !!inp.value); setze(inp.value); });
  inp.addEventListener("keydown", e => { if(e.key === "Enter") inp.blur(); });
  box.querySelector(".x").onclick = () => { inp.value = ""; box.classList.remove("voll"); setze(""); inp.focus(); };
}
suchFeld("#suchA", v => { sucheA = v; renderAngebote(); });
suchFeld("#suchV", v => { sucheV = v; renderProdukte(); });
$("#offFilter").addEventListener("click", e => {
  const b = e.target.closest("button[data-f]"); if(!b) return;
  offFilter = b.dataset.f; save("filter", offFilter); renderAngebote();
});

/* ---------- Verlauf ---------- */
function rhythmus(pid){
  const alle = ANGEBOTE.filter(o => o.produkt === pid && meineMaerkte.includes(o.markt) && !istDauer(o));
  const wochen = [...new Set(alle.map(o => { const d = parseDay(o.von); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return isoDay(d); }))].sort();
  if(wochen.length < 3) return null;
  const abst = []; for(let i = 1; i < wochen.length; i++) abst.push((parseDay(wochen[i]) - parseDay(wochen[i-1])) / 86400000);
  abst.sort((a,b) => a-b);
  const w = Math.max(1, Math.round(abst[Math.floor(abst.length / 2)] / 7));
  const naechste = parseDay(wochen[wochen.length - 1]); do naechste.setDate(naechste.getDate() + w * 7); while(isoDay(naechste) < heute());
  return {wochen: w, naechste: isoDay(naechste)};
}
function renderProdukte(){
  const h = heute();
  const q = norm(sucheV);
  const liste0 = PRODUKTE.filter(p => prodPasst(p, q));
  if(!liste0.length){ $("#products").innerHTML = `<div class="card empty"><div class="big">🔍</div>Kein Produkt gefunden für „${esc(sucheV)}“.<br><span class="note">Trag es einfach auf deiner Liste ein – dann wird es ab jetzt mitgesucht.</span></div>`; return; }
  $("#products").innerHTML = liste0.map(p => {
    const hist = ANGEBOTE.filter(o => o.produkt === p.id && meineMaerkte.includes(o.markt)).sort((a,b) => b.von.localeCompare(a.von));
    const akt = echte(p.id)[0];
    const letzt = hist.find(o => o.bis < h && !istDauer(o));
    let sub, hot = false;
    if(akt){ const w = wann(akt); sub = `🏷️ ${euro(akt.preis)} bei ${markt(akt.markt).name} · ${w.txt}`; hot = true; }
    else if(letzt) sub = `Zuletzt im Angebot: ${datum(letzt.von)}`;
    else sub = "Noch kein Angebot gefunden";
    let det = "";
    if(openProd === p.id){
      const r = rhythmus(p.id);
      const tief = guenstigstes(hist);
      const jetztLabel = akt && akt.von <= h ? "Jetzt im Angebot" : "Nächstes Angebot";
      det = `<div class="detail"><div class="facts">
        <div class="fact"><span class="k">Letztes Angebot</span><span class="v">${letzt ? `${esc(datum(letzt.von))}<br>${esc(markt(letzt.markt).name)} · ${esc(euro(letzt.preis))}` : "–"}</span></div>
        <div class="fact"><span class="k">${jetztLabel}</span><span class="v">${akt ? `${esc(wann(akt).txt)}<br>${esc(markt(akt.markt).name)} · ${esc(euro(akt.preis))}` : r ? `etwa ab ${esc(kurz(r.naechste))}<br><span class="note">geschätzt</span>` : "noch unbekannt"}</span></div>
        <div class="fact"><span class="k">Rhythmus</span><span class="v">${r ? `etwa alle ${r.wochen} Woche${r.wochen > 1 ? "n" : ""}` : `<span class="note">noch zu wenig Daten</span>`}</span></div>
        <div class="fact"><span class="k">Bester Preis bisher</span><span class="v">${tief ? `${esc(euro(tief.preis))}${grundpreis(tief) ? ` <span class="note">(${esc(grundpreis(tief))})</span>` : ""}<br><span class="note">${esc(titel(tief))} · ${esc(markt(tief.markt).name)}</span>` : "–"}</span></div>
      </div>
      ${alarmHtml(p, hist)}
      ${hist.length ? `<table>${hist.slice(0, 25).map(o => `<tr><td>${esc(datum(o.von))}</td><td>${esc(markt(o.markt).name)}<br><span class="note">${esc(titel(o))}${o.menge ? " · " + esc(o.menge) : ""}</span></td><td class="r">${esc(euro(o.preis))}${grundpreis(o) ? `<br><span class="note">${esc(grundpreis(o))}</span>` : ""}</td></tr>`).join("")}</table>` : ""}
      </div>`;
    }
    return `<div class="card" data-p="${esc(p.id)}"><div class="prod">${prodTile(p)}
      <div class="pm"><b>${esc(p.name)}${alarme[p.id] ? " 🔔" : ""}</b><span class="${hot ? "hot" : ""}">${esc(sub)}</span></div><span class="go">${openProd === p.id ? "▴" : "▾"}</span></div>${det}</div>`;
  }).join("");
}
$("#products").addEventListener("click", e => {
  if(e.target.closest("a") || alarmKlick(e)) return;
  const c = e.target.closest(".card[data-p]"); if(!c) return;
  openProd = openProd === c.dataset.p ? null : c.dataset.p; renderProdukte();
});

/* ---------- Märkte ---------- */
function renderMaerkte(){
  $("#mkSet").innerHTML = MAERKTE.map(m => `<label><span class="dot" style="background:${safeColor(m.farbe)}"></span>${esc(m.name)}<input type="checkbox" value="${esc(m.id)}" ${meineMaerkte.includes(m.id) ? "checked" : ""}></label>`).join("");
}
$("#mkSet").addEventListener("change", () => {
  meineMaerkte = [...document.querySelectorAll("#mkSet input:checked")].map(i => i.value);
  save("maerkte", meineMaerkte); renderListe(); renderAngebote(); renderProdukte(); renderProspekte();
});

/* ---------- Navigation ---------- */
/* Zurück-Taste (Android): jede offene Ebene – Ansicht, Fenster, Scanner, Bild – bekommt einen
   eigenen Verlaufseintrag. „Zurück“ schließt dann die oberste Ebene, statt die App zu beenden. */
let popIgnorieren = 0;
function ebeneAuf(name){ try{ history.pushState({ebene: name}, ""); }catch(e){} }
function ebeneZu(){ if(history.state && history.state.ebene){ popIgnorieren++; history.back(); } }
const aktuelleAnsicht = () => (document.querySelector(".view.on")?.id || "v-liste").slice(2);
window.addEventListener("popstate", () => {
  if(popIgnorieren > 0){ popIgnorieren--; return; }
  const offen = sel => $(sel).classList.contains("on");
  if(offen("#zoom")) schliesseBild(false);
  else if(offen("#scanSheet")) stopScan(true);
  else if(offen("#vorratSheet")) closeVorrat(true);
  else if(offen("#editSheet")) closeEdit(true);
  else if(aktuelleAnsicht() !== "liste") show("liste", true);
});
function show(v, vomZurueck){
  const vorher = aktuelleAnsicht();
  if(vomZurueck !== true && vorher !== v){
    if(vorher === "liste") ebeneAuf("ansicht");
    else if(v === "liste") ebeneZu();
  }
  document.querySelectorAll(".view").forEach(s => s.classList.toggle("on", s.id === "v-" + v));
  document.querySelectorAll("nav button").forEach(b => b.classList.toggle("on", b.dataset.v === v));
  window.scrollTo({top:0});
}
document.querySelector("nav").addEventListener("click", e => { const b = e.target.closest("button[data-v]"); if(b) show(b.dataset.v); });
function renderAll(){ renderListe(); renderVorrat(); renderAngebote(); renderProdukte(); renderMaerkte(); renderProspekte(); renderHinweise(); }

/* ---------- Scanner ---------- */
let scanner = null, scanning = false, busy = false, scanZiel = "liste";
const SCAN_TITEL = {liste:"📷 Barcode scannen", einraeumen:"📥 Einräumen: Barcode scannen", verbraucht:"📤 Aufgebraucht: Barcode scannen"};
async function startScan(ziel){
  scanZiel = SCAN_TITEL[ziel] ? ziel : "liste";
  $("#scanTitel").textContent = SCAN_TITEL[scanZiel];
  if(!$("#scanSheet").classList.contains("on")){ $("#scanSheet").classList.add("on"); ebeneAuf("scan"); }
  if(typeof Html5Qrcode === "undefined"){ $("#scanMsg").textContent = "Scanner konnte nicht geladen werden. Bitte den Namen eintippen."; return; }
  $("#scanMsg").textContent = "Halte den Barcode in den Rahmen …";
  const F = Html5QrcodeSupportedFormats;
  scanner = scanner || new Html5Qrcode("reader", {formatsToSupport:[F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E], verbose:false, experimentalFeatures:{useBarCodeDetectorIfSupported:true}});
  try{
    await scanner.start({facingMode:"environment"}, {fps:10, qrbox:{width:260, height:140}}, onCode);
    scanning = true;
  }catch(e){
    $("#scanMsg").textContent = "Kein Kamerazugriff. Bitte die Kamera erlauben oder den Namen eintippen.";
  }
}
async function stopScan(vomZurueck){
  const warOffen = $("#scanSheet").classList.contains("on");
  $("#scanSheet").classList.remove("on");
  if(warOffen && vomZurueck !== true) ebeneZu();
  try{ if(scanner && scanning) await scanner.stop(); }catch(e){}
  scanning = false;
}
function katAusOFF(tags){
  // Oberbegriffe wie „plant-based-foods-and-beverages“ führen in die Irre und werden ignoriert
  const weg = /^(en:)?(plant-based-foods-and-beverages|plant-based-foods|foods-and-beverages|beverages-and-beverages-preparations|groceries|meals)$/;
  const t = " " + (tags || []).map(x => String(x).toLowerCase()).filter(x => !weg.test(x)).join(" ") + " ";
  const hat = re => re.test(t);
  if(hat(/frozen/)) return "tk";
  if(hat(/(^| )(en:)?(beverages|sodas|waters|juices|fruit-juices|coffees|teas|beers|wines|energy-drinks|soft-drinks|carbonated-drinks|plant-based-milk|milk-substitutes)( |$)/) || hat(/coffee|-drinks /)) return "getraenke";
  if(hat(/meats|sausages|hams|poultr|chicken|beef|pork|fishes|seafood/)) return "fleisch";
  if(hat(/dairies|cheeses|yogurts|milks|butters|creams|eggs|quarks|desserts|margarines|spreadable-fats/)) return "kuehl";
  if(hat(/breads|pastries|viennoiseries|toasts|rolls/)) return "brot";
  if(hat(/chocolates|sweet-snacks|biscuits|cakes|candies|confectioner|cocoa|hazelnut-spreads|salty-snacks|chips|crisps|snacks|cereal-bars/)) return "suess";
  if(hat(/pastas|rices|flours|sugars|oils|cereals|canned|sauces|condiments|ketchup|mustards|mayonnaises|salts|spreads|legumes|spices|soups|vinegars|honeys|jams|fats|baking/)) return "vorrat";
  if(hat(/fresh-fruits|fresh-vegetables|fruits|vegetables|potatoes|salads/)) return "obstgemuese";
  return null;
}
async function onCode(code){
  if(busy) return; busy = true;
  code = String(code).replace(/\D/g, "");
  await stopScan();
  if(code.length < 8 || code.length > 14){ busy = false; toast("Barcode nicht erkannt"); return; }
  if(scanZiel !== "liste"){ const v = vorrat.find(x => x.code === code); if(v){ busy = false; vorratAendern(v, (scanZiel === "verbraucht" ? -1 : 1) * vStep(v)); return; } }
  toast("Suche Produkt …");
  const info = await offLaden(code);
  busy = false;
  if(info){
    const marke = String(info.brands || "").split(",")[0].trim().slice(0, 60);
    let name = String(info.product_name_de || info.product_name || info.generic_name_de || "").trim();
    if(marke && name.toLowerCase().startsWith(marke.toLowerCase())) name = name.slice(marke.length).trim() || name;
    const inhalt = String(info.quantity || "").trim();
    if(inhalt && name.toLowerCase().includes(inhalt.toLowerCase())) name = name.replace(new RegExp(inhalt.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), "").trim();
    name = name.replace(/\s+\d+([.,]\d+)?\s*(x\s*\d+([.,]\d+)?\s*)?(g|kg|ml|l|cl|stück|stk)\b.*$/i, "").trim() || name;
    if(!name) name = marke || "Produkt " + code;
    const k = katAusOFF(info.categories_tags);
    if(scanZiel !== "liste"){ vorratScan(scanZiel, {code, name, marke, kat: k || undefined, bild: safeImg(info.image_front_small_url) || ""}); return; }
    const extra = {code, katV3: true, marke, inhalt: String(info.quantity || "").trim().slice(0, 30), bild: safeImg(info.image_front_small_url) || "", suche: (info.categories_tags || []).join(" ").replace(/en:|de:|-/g, " ")};
    if(k) extra.kat = k;
    const it = addItem(name, extra);
    toast("✓ " + (marke ? marke + " " : "") + name.slice(0, 40));
    if(it) setTimeout(() => openEdit(it.id), 350);
  } else if(PRODUKTE.some(p => Array.isArray(p.codes) && p.codes.includes(code))){
    // Barcode ist aus früheren Scans bekannt, auch wenn die Datenbank nicht erreichbar ist
    const p = PRODUKTE.find(p => Array.isArray(p.codes) && p.codes.includes(code));
    if(scanZiel !== "liste"){ vorratScan(scanZiel, {code, name: p.name, marke: "", kat: p.kategorie, bild: ""}); return; }
    addItem(p.name, {code, produkt: p.id}); toast("✓ " + p.name);
  } else if(scanZiel !== "liste"){
    show("vorrat"); $("#vNeu").focus();
    toast(scanZiel === "verbraucht" ? "Produkt nicht gefunden – bitte im Vorrat mit „−“ abziehen" : "Produkt nicht in der Datenbank – bitte Namen eintippen");
  } else {
    $("#newItem").value = ""; $("#newItem").placeholder = "Nicht gefunden – Namen eintippen"; $("#newItem").focus();
    toast("Produkt nicht in der Datenbank – bitte Namen eintippen");
  }
}
$("#btnScan").onclick = () => startScan("liste");
$("#btnScanClose").onclick = () => stopScan();

/* ---------- Neue Version sofort laden ----------
   Die installierte App holt index.html sonst bis zu 10 Minuten aus dem Zwischenspeicher.
   Gibt es eine neuere Version, wird sie einmal frisch geladen. */
const APP_VERSION = (document.querySelector('script[src*="app.js"]')?.getAttribute("src").match(/v=(\d+)/) || [])[1] || "?";
$("#appVersion").textContent = "Version " + APP_VERSION;
function aufUpdatePruefen(){
  if(location.hash) return;
  fetch("./?nc=" + Date.now(), {cache: "no-store"}).then(r => r.ok ? r.text() : "").then(t => {
    const neu = (t.match(/app\.js\?v=(\d+)/) || [])[1];
    if(!neu || neu === APP_VERSION || sessionStorage.getItem("einkauf.update") === neu) return;
    sessionStorage.setItem("einkauf.update", neu);
    location.replace("./?v=" + neu);
  }).catch(() => {});
}

/* ---------- Feiertage (Bayern) und Ladenschluss ---------- */
function ostern(j){
  const a=j%19,b=Math.floor(j/100),c=j%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451);
  return new Date(j, Math.floor((h+l-7*m+114)/31)-1, (h+l-7*m+114)%31+1);
}
const plusTage = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const FEST = {"01-01":"Neujahr","01-06":"Heilige Drei Könige","05-01":"Tag der Arbeit","08-15":"Mariä Himmelfahrt","10-03":"Tag der Deutschen Einheit","11-01":"Allerheiligen","12-25":"1. Weihnachtstag","12-26":"2. Weihnachtstag"};
function feiertag(d){
  const f = FEST[isoDay(d).slice(5)]; if(f) return f;
  const o = ostern(d.getFullYear()), i = isoDay(d);
  for(const [n, name] of [[-2,"Karfreitag"],[1,"Ostermontag"],[39,"Christi Himmelfahrt"],[50,"Pfingstmontag"],[60,"Fronleichnam"]]) if(isoDay(plusTage(o, n)) === i) return name;
  return null;
}
const ladenZu = d => d.getDay() === 0 || !!feiertag(d);
// Hinweis, wenn in den nächsten 4 Tagen ein Feiertag oder Heiligabend ansteht
function ladenHinweis(){
  const h = parseDay(heute()); let ft = null;
  for(let n = 0; n <= 4 && !ft; n++){ const d = plusTage(h, n); if(feiertag(d)) ft = d; }
  if(!ft) return null;
  let a = ft, e = ft;
  while(ladenZu(plusTage(a, -1))) a = plusTage(a, -1);
  while(ladenZu(plusTage(e, 1))) e = plusTage(e, 1);
  const n = Math.round((e - a) / 86400000) + 1, vor = plusTage(a, -1), auf = plusTage(e, 1);
  const rel = d => { const t = tageBis(isoDay(d)); return (t === 0 ? "Heute, " : t === 1 ? "Morgen, " : "") + kurz(isoDay(d)); };
  const namen = []; for(let d = a; d <= e; d = plusTage(d, 1)) if(feiertag(d)) namen.push(feiertag(d));
  let t = "";
  if(vor >= h){
    const mt = isoDay(vor).slice(5);
    t = mt === "12-24" ? `<b>${rel(vor)}: Läden nur bis 14 Uhr offen.</b> ` : mt === "12-31" ? `<b>${rel(vor)} ist Silvester:</b> Viele Märkte schließen früher. ` : `<b>${rel(vor)} ist der letzte Einkaufstag</b> vor dem Feiertag. `;
  }
  t += `${n === 1 ? `${rel(a)} ist zu` : `Danach ${n} Tage zu`.replace("Danach", vor >= h ? "Danach" : "Zurzeit")} (${namen.join(", ")}). Wieder offen ab ${kurz(isoDay(auf))}`;
  return {key: isoDay(ft), html: t, emoji: isoDay(ft).slice(5, 7) === "12" ? "🎄" : "📅"};
}

/* ---------- Preisalarm ---------- */
// alarme[produkt] = {preis, je, claude}; je = "kg", "l", … oder "" für den Packungspreis
let alarme = load("alarme", {}); if(!alarme || typeof alarme !== "object" || Array.isArray(alarme)) alarme = {};
let alarmWeg = load("alarmweg", {}); if(!alarmWeg || typeof alarmWeg !== "object") alarmWeg = {};
const JE_TXT = {kg:"pro Kilo", l:"pro Liter", wl:"pro Waschladung", rolle:"pro Rolle", "stück":"pro Stück", beutel:"pro Beutel"};
const zahlEin = s => { const n = Number(String(s || "").replace(/[€\s]/g, "").replace(",", ".")); return isFinite(n) && n > 0 && n < 1000 ? Math.round(n * 100) / 100 : null; };
function alarmTreffer(pid){
  const a = alarme[pid]; if(!a) return null;
  const wert = o => { if(!a.je) return o.preis; const v = vergleich(o); return v && v.je === a.je ? v.wert : null; };
  return echte(pid).map(o => ({o, w: wert(o)})).filter(x => x.w !== null && x.w <= a.preis + 0.001).sort((x, y) => x.w - y.w)[0] || null;
}
const offKey = o => [o.produkt, o.markt, o.von, o.preis].join("|");
function alarmSenden(pid, a){
  fetch(WUNSCH_URL, {method:"POST", body: JSON.stringify({alarm: pid, p: a ? a.preis : 0, j: a ? a.je : ""})})
    .then(r => { if(!r.ok) throw 0; }).catch(() => toast("⚠️ Alarm gilt in der App. Die Claude-Nachricht konnte nicht eingerichtet werden."));
}
function alarmHtml(p, hist){
  const a = alarme[p.id], je = a ? a.je : (bezug(hist) || "");
  return `<div class="alarm"><b>🔔 Preisalarm</b>
    <div class="alarm-z"><input class="field" inputmode="decimal" data-al="${esc(p.id)}" data-je="${esc(je)}" value="${a ? esc(a.preis.toFixed(2).replace(".", ",")) : ""}" placeholder="Wunschpreis" aria-label="Wunschpreis in Euro" maxlength="7"><span>€ ${esc(JE_TXT[je] || "je Packung")}</span></div>
    <label class="alarm-c"><input type="checkbox" data-alc="${esc(p.id)}" ${a && a.claude ? "checked" : ""}> auch als Nachricht in Tekins Claude-App</label>
    <div class="row-actions" style="margin-top:8px"><button class="btn small" data-als="${esc(p.id)}">${a ? "Ändern" : "Alarm stellen"}</button>${a ? `<button class="btn ghost small" data-alx="${esc(p.id)}">Ausschalten</button>` : ""}</div></div>`;
}
function alarmKlick(e){
  const s = e.target.closest("button[data-als]"), x = e.target.closest("button[data-alx]");
  if(s){
    const pid = s.dataset.als, inp = document.querySelector(`input[data-al="${CSS.escape(pid)}"]`), n = zahlEin(inp.value);
    if(n === null){ toast("Bitte einen Preis eintragen, z. B. 9,99"); inp.focus(); return true; }
    const vor = alarme[pid], cl = document.querySelector(`input[data-alc="${CSS.escape(pid)}"]`).checked;
    alarme[pid] = {preis: n, je: inp.dataset.je, claude: cl}; save("alarme", alarme);
    if(cl) alarmSenden(pid, alarme[pid]); else if(vor && vor.claude) alarmSenden(pid, null);
    const t = alarmTreffer(pid); renderAll();
    toast(t ? `🔔 Gibt es schon: ${euro(t.o.preis)} bei ${markt(t.o.markt).name}` : "🔔 Alarm ist gestellt"); return true;
  }
  if(x){ const a = alarme[x.dataset.alx]; if(a && a.claude) alarmSenden(x.dataset.alx, null); delete alarme[x.dataset.alx]; save("alarme", alarme); renderAll(); toast("Alarm ausgeschaltet"); return true; }
  return !!e.target.closest(".alarm");
}

/* ---------- Hinweise über der Liste ---------- */
function renderHinweise(){
  let html = "";
  const l = ladenHinweis();
  if(l && load("ladenweg", "") !== l.key) html += `<div class="hinw laden"><span class="he">${l.emoji}</span><div>${l.html}</div><button data-hw="laden" data-k="${esc(l.key)}" aria-label="Hinweis ausblenden">✕</button></div>`;
  for(const pid of Object.keys(alarme)){
    const p = produkt(pid), t = p && alarmTreffer(pid); if(!t || alarmWeg[pid] === offKey(t.o)) continue;
    html += `<div class="hinw al"><span class="he">🔔</span><div><b>${esc(p.name)} unter deinem Wunschpreis:</b> ${esc(euro(t.o.preis))}${grundpreis(t.o) ? ` (${esc(grundpreis(t.o))})` : ""} bei ${esc(markt(t.o.markt).name)}, ${esc(wann(t.o).txt)}</div><button data-hw="alarm" data-k="${esc(pid)}" aria-label="Hinweis ausblenden">✕</button></div>`;
  }
  const pl = planRechnen(heute());
  if(pl.zwei.length && pl.gesamt >= 3){
    const n = pl.zwei.length === 2 ? pl.zwei.map(id => markt(id).name).join(" + ") : markt(pl.zwei[0]).name;
    html += `<button class="hinw plan" id="zumPlan"><span class="he">🧭</span><div><b>Einkaufsplan:</b> ${esc(n)} – ${pl.nZwei} von ${pl.gesamt} Sachen im Angebot</div><span class="go">›</span></button>`;
  }
  $("#hinweise").innerHTML = html;
}
$("#hinweise").addEventListener("click", e => {
  if(e.target.closest("#zumPlan")){ offSort = "plan"; save("sort", offSort); show("angebote"); renderAngebote(); return; }
  const b = e.target.closest("button[data-hw]"); if(!b) return;
  if(b.dataset.hw === "laden") save("ladenweg", b.dataset.k);
  else { const t = alarmTreffer(b.dataset.k); if(t){ alarmWeg[b.dataset.k] = offKey(t.o); save("alarmweg", alarmWeg); } }
  renderHinweise();
});

/* ---------- Einkaufsplan: Welche Märkte lohnen sich für die Liste? ---------- */
let planTag = null, planWahl = null;
function planRechnen(tag){
  const items = liste.filter(i => !i.done);
  // je Eintrag: bestes passendes Angebot pro Markt an diesem Tag
  const zeilen = items.map(i => {
    const offs = i.produkt ? echte(i.produkt).filter(o => o.von <= tag && o.bis >= tag && markePasst(o, i)) : [];
    offs.sort(nachPreis(offs)); const pm = {};
    offs.forEach((o, n) => { if(!pm[o.markt]) pm[o.markt] = {o, rang: n}; });
    return {i, pm};
  });
  const ids = MAERKTE.map(m => m.id).filter(id => zeilen.some(z => z.pm[id]));
  // Erst zählt, wie viel man bekommt, dann wie oft dort das günstigste Angebot ist
  const wert = ms => { let n = 0, r = 0; for(const z of zeilen){ const t = ms.map(m => z.pm[m]).filter(Boolean); if(t.length){ n++; r += Math.min(...t.map(x => x.rang)); } } return {ms, n, r}; };
  const besser = (a, b) => b.n - a.n || a.r - b.r || a.ms.length - b.ms.length;
  const einzeln = ids.map(id => wert([id])).sort(besser);
  const paare = []; ids.forEach((a, x) => ids.slice(x + 1).forEach(b => paare.push(wert([a, b])))); paare.sort(besser);
  const e = einzeln[0], p = paare[0], zwei = p && p.n > e.n ? p : e;
  return {zeilen, einzeln, gesamt: items.length, zwei: zwei ? zwei.ms : [], nZwei: zwei ? zwei.n : 0};
}
function renderPlan(){
  const h = heute();
  const tage = [h, ...[...new Set(ANGEBOTE.filter(o => o.von > h && !istDauer(o) && meineMaerkte.includes(o.markt)).map(o => o.von))].sort().slice(0, 2)];
  if(!tage.includes(planTag)) planTag = h;
  const pl = planRechnen(planTag);
  $("#mkPick").innerHTML = "";
  const tagBtn = tage.map(t => `<button data-pt="${t}" class="${t === planTag ? "on" : ""}">${t === h ? "Heute" : kurz(t)}</button>`).join("");
  const kopf = `<div class="chips" style="margin-top:4px">${tagBtn}</div>${ladenZu(parseDay(planTag)) ? `<div class="card note">📅 ${planTag === h ? "Heute" : kurz(planTag)} haben die Läden zu.</div>` : ""}`;
  if(!pl.gesamt){ $("#offers").innerHTML = kopf + `<div class="card empty"><div class="big">🧭</div>Trag zuerst etwas auf deiner Liste ein. Dann siehst du hier, welche Märkte sich lohnen.</div>`; return; }
  if(!pl.zwei.length){ $("#offers").innerHTML = kopf + `<div class="card empty"><div class="big">🔎</div>Für deine Liste gibt es an diesem Tag keine passenden Angebote.</div>`; return; }
  let ms = planWahl && planWahl.length && planWahl.every(id => pl.einzeln.some(x => x.ms[0] === id)) ? planWahl : pl.zwei;
  const nach = {}; const rest = [];
  for(const z of pl.zeilen){ const t = ms.filter(m => z.pm[m]).sort((a, b) => z.pm[a].rang - z.pm[b].rang)[0]; if(t) (nach[t] = nach[t] || []).push({i: z.i, o: z.pm[t].o, best: z.pm[t].rang === 0}); else rest.push(z.i); }
  const wahl = pl.einzeln.map(x => { const id = x.ms[0], m = markt(id), on = ms.includes(id); return `<button data-pm="${esc(id)}" class="${on ? "on" : ""}" aria-pressed="${on}" style="${on ? `background:${safeColor(m.farbe)}` : ""}"><span class="dot" style="background:${on ? "#fff" : safeColor(m.farbe)}"></span>${esc(m.name)} <span class="n">${x.n}</span></button>`; }).join("");
  const n = Object.values(nach).reduce((a, b) => a + b.length, 0);
  const zeile = ({i, o, best}) => `<div class="off"><button class="chk" data-pi="${esc(i.id)}" aria-label="${esc(i.text)} abhaken"></button><div class="off-main"><b>${esc(i.text)}</b>${mengeText(i) ? ` <span class="qty">${esc(mengeText(i))}</span>` : ""}<br><span class="note">${esc(titel(o))}${o.menge ? " · " + esc(o.menge) : ""}</span><div class="when">${esc(wann(o).txt)}</div></div>${preisHtml(o, best)}</div>`;
  $("#offers").innerHTML = kopf + `<div class="card"><b>${esc(ms.map(id => markt(id).name).join(" + "))}: ${n} von ${pl.gesamt} Sachen im Angebot</b><div class="note" style="margin:2px 0 8px">Die Zahl zeigt, wie viel es im Markt von deiner Liste im Angebot gibt. Tippe, um Märkte an- oder abzuwählen.</div><div class="mkpick" style="flex-wrap:wrap">${wahl}</div></div>` +
    ms.filter(id => nach[id]).map(id => `<div class="card"><div class="mkhead"><span class="mkname" style="background:${safeColor(markt(id).farbe)}">${esc(markt(id).name)}</span><span class="cnt">${nach[id].length} auf dem Zettel</span></div>${nach[id].map(zeile).join("")}</div>`).join("") +
    (rest.length ? `<div class="card"><b>Ohne Angebot</b> <span class="note">– nimm es mit, wo du gerade bist</span>${rest.map(i => `<div class="off"><button class="chk" data-pi="${esc(i.id)}" aria-label="${esc(i.text)} abhaken"></button><div class="off-main">${esc(i.text)}${i.marke ? ` <span class="note">· ${esc(i.marke)}</span>` : ""}</div></div>`).join("")}</div>` : "");
}
$("#offers").addEventListener("click", e => {
  const t = e.target.closest("button[data-pt]"), m = e.target.closest("button[data-pm]"), i = e.target.closest("button[data-pi]");
  if(t){ planTag = t.dataset.pt; planWahl = null; renderPlan(); }
  else if(m){ const akt = [...document.querySelectorAll("#offers button[data-pm].on")].map(b => b.dataset.pm); planWahl = akt.includes(m.dataset.pm) ? akt.filter(x => x !== m.dataset.pm) : [...akt, m.dataset.pm]; renderPlan(); }
  else if(i){ const it = liste.find(x => x.id === i.dataset.pi); if(it){ if(!planWahl) planWahl = [...document.querySelectorAll("#offers button[data-pm].on")].map(b => b.dataset.pm); it.done = true; save("liste", liste); renderAll(); toast(`✓ ${it.text} im Wagen`); } }
});

/* ---------- Familienliste: gemeinsam, live, Ende-zu-Ende verschlüsselt ----------
   In der Datenbank liegt je Eintrag nur verschlüsselter Text. Der Schlüssel steckt im Einladungslink hinter dem #
   und wird nie an einen Server geschickt. Je Eintrag gewinnt die neueste Änderung (z). */
const DB_URL = "https://kompass-spiele-default-rtdb.europe-west1.firebasedatabase.app";
let familie = load("familie", null), fKey = null, fQuelle = null, fStatus = "aus", fTimer = 0, fLaeuft = false, fErst = load("ferst", false);
const FELDER = ["text","done","menge","einheit","marke","notiz","kat","katManuell","prio","code","bild","inhalt","von","angefragt"];
const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const ub64 = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
const zufall = n => b64u(crypto.getRandomValues(new Uint8Array(n)));
const fOk = f => !!f && typeof f === "object" && /^[A-Za-z0-9_-]{32}$/.test(f.id || "") && /^[A-Za-z0-9_-]{43}$/.test(f.key || "");
if(!fOk(familie)) familie = null;
const fSchluessel = async () => fKey || (fKey = await crypto.subtle.importKey("raw", ub64(familie.key), "AES-GCM", false, ["encrypt", "decrypt"]));
async function fZu(o){ const iv = crypto.getRandomValues(new Uint8Array(12)); return b64u(iv) + "." + b64u(await crypto.subtle.encrypt({name:"AES-GCM", iv}, await fSchluessel(), new TextEncoder().encode(JSON.stringify(o)))); }
async function fAuf(s){ try{ const [a, b] = String(s).split("."); return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:"AES-GCM", iv: ub64(a)}, await fSchluessel(), ub64(b)))); }catch(e){ return null; } }
const fKern = i => { const o = {}; for(const f of FELDER) if(i[f] !== undefined && i[f] !== null && i[f] !== "" && i[f] !== false) o[f] = i[f]; return o; };
function fPruefen(o){
  if(!o || typeof o.text !== "string" || !o.text.trim()) return null;
  const t = (x, n) => typeof x === "string" ? x.slice(0, n) : "";
  const m = Number(o.menge), r = {text: o.text.trim().slice(0, 80), done: o.done === true, menge: m > 0 && m < 100000 ? m : 1, einheit: EINHEITEN.includes(o.einheit) ? o.einheit : "", marke: t(o.marke, 60), notiz: t(o.notiz, 200), inhalt: t(o.inhalt, 30), bild: safeImg(o.bild) || "", von: t(o.von, 20)};
  if(typeof o.code === "string" && /^\d{8,14}$/.test(o.code)) r.code = o.code;
  if(KATS.some(k => k.id === o.kat)) r.kat = o.kat;
  if(o.katManuell === true) r.katManuell = true; if(o.prio === true) r.prio = true; if(o.angefragt === true) r.angefragt = true;
  return r;
}
function fSetze(s){ if(fStatus !== s){ fStatus = s; renderFamilie(); } }
// Eigene Änderungen erkennen: Vergleich mit dem zuletzt abgeglichenen Stand
function fVergleiche(){
  if(!familie || fErst) return;
  const snap = load("fsnap", {}); let neu = false; const da = new Set();
  for(const i of liste){
    if(!/^[a-z0-9]{4,20}$/.test(i.id || "")) i.id = uid();
    if(!snap[i.id] && !i.von && familie.name) i.von = familie.name;
    da.add(i.id); const j = JSON.stringify(fKern(i)), s = snap[i.id];
    if(!s || s.j !== j){ snap[i.id] = {j, z: Math.max(Date.now(), (s ? s.z : 0) + 1), d: 1}; neu = true; }
  }
  for(const id of Object.keys(snap)) if(!da.has(id) && snap[id].j !== null){ snap[id] = {j: null, z: Math.max(Date.now(), snap[id].z + 1), d: 1}; neu = true; }
  if(neu){ save("fsnap", snap); fSenden(); }
}
async function fSenden(){
  if(!familie || fLaeuft || fErst) return; const f = familie;
  const snap = load("fsnap", {}), ids = Object.keys(snap).filter(id => snap[id].d); if(!ids.length) return;
  fLaeuft = true; let ok = false;
  try{
    const body = {}, z = {};
    for(const id of ids.slice(0, 200)){ const s = snap[id]; z[id] = s.z; body[id] = await fZu({...(s.j === null ? {weg: 1} : JSON.parse(s.j)), z: s.z, wer: f.name || ""}); }
    const r = await fetch(`${DB_URL}/einkauf/${f.id}/e.json?print=silent`, {method: "PATCH", body: JSON.stringify(body)});
    if(r.status === 401 || r.status === 403) fSetze("gesperrt");
    else if(r.ok && familie === f){ const n = load("fsnap", {}); for(const id in z) if(n[id] && n[id].z === z[id]) delete n[id].d; save("fsnap", n); ok = true; }
  }catch(e){}
  fLaeuft = false; clearTimeout(fTimer);
  const offen = Object.values(load("fsnap", {})).some(s => s.d);
  if(offen && familie) fTimer = setTimeout(fSenden, ok ? 200 : 15000);
  if(ok && !fQuelle) fVerbinden();
  if(!ok && fStatus !== "gesperrt") fSetze("wartet");
}
// Änderungen der anderen übernehmen; voll = kompletter Stand vom Server
async function fEmpfangen(daten, voll){
  const f = familie, roh = Object.entries(daten || {}).filter(([id]) => /^[a-z0-9]{4,20}$/.test(id));
  const klar = await Promise.all(roh.map(async ([id, v]) => [id, v === null ? null : await fAuf(v)]));
  if(familie !== f || !f) return;
  const snap = load("fsnap", {}), meld = []; let neu = false; const alt = new Set();
  if(fErst){
    // Beim Beitreten: gleiche offene Einträge nicht doppelt anlegen
    const dort = new Set(klar.filter(([, o]) => o && !o.weg && !o.done && typeof o.text === "string").map(([, o]) => norm(o.text)));
    const alle = new Set(klar.filter(([, o]) => o && !o.weg && typeof o.text === "string").map(([, o]) => norm(o.text)));
    // Nach dem Einspielen einer Sicherung ("wieder") gilt der Stand der Familie, nicht die alte Datei
    liste = fErst === "wieder" && alle.size ? [] : liste.filter(i => snap[i.id] || !(i.done ? alle : dort).has(norm(i.text))); neu = true;
  }
  for(const [id, o] of klar){
    if(!o || !(o.z > 0)) continue; const s = snap[id];
    if(o.weg && Date.now() - o.z > 45 * 864e5) alt.add(id);
    if(s && s.z >= o.z) continue;
    const i = liste.findIndex(x => x.id === id), wer = String(o.wer || "Jemand").slice(0, 20), fremd = o.wer !== f.name;
    if(o.weg){ if(i >= 0){ if(fremd && !liste[i].done) meld.push(`${wer} hat ${liste[i].text} gelöscht`); liste.splice(i, 1); neu = true; } snap[id] = {j: null, z: o.z}; continue; }
    const p = fPruefen(o); if(!p) continue;
    const vor = i >= 0 ? liste[i] : null, it = {id, ...p};
    if(vor){ for(const k of ["katV3", "geprueft", "produktFest", "produkt"]) if(vor[k] !== undefined && vor.text === p.text) it[k] = vor[k]; }
    if(!it.produktFest) it.produkt = erkenne(it.text + " " + (it.marke || ""), it.code, it.code && !it.katManuell ? it.kat : null);
    if(vor) liste[i] = it; else liste.unshift(it);
    if(fremd) meld.push(!vor ? `${wer}: ${it.text} dazu` : it.done && !vor.done ? `${wer} hat ${it.text} abgehakt ✓` : !it.done && vor.done ? `${wer}: ${it.text} wieder offen` : `${wer} hat ${it.text} geändert`);
    snap[id] = {j: JSON.stringify(fKern(it)), z: o.z}; neu = true;
  }
  // Vom Server verschwundene, längst abgeglichene Einträge entfernen (nur, wenn dort überhaupt etwas liegt)
  if(voll && roh.length){ const dort = new Set(roh.map(x => x[0])); for(const id of Object.keys(snap)) if(!dort.has(id) && !snap[id].d){ if(snap[id].j !== null){ liste = liste.filter(i => i.id !== id); neu = true; } delete snap[id]; } }
  if(voll && !roh.length) for(const s of Object.values(snap)) if(s.j !== null) s.d = 1;
  save("fsnap", snap); const erst = fErst; fErst = false;
  if(neu) saveRoh("liste", liste);
  if(alt.size && !erst) fetch(`${DB_URL}/einkauf/${f.id}/e.json?print=silent`, {method: "PATCH", body: JSON.stringify(Object.fromEntries([...alt].map(x => [x, null])))}).catch(() => {});
  if(neu && !editId && !vorratEditId) renderAll();
  if(meld.length && !erst) toast(meld.length === 1 ? "👨‍👩‍👧 " + meld[0] : `👨‍👩‍👧 ${meld.length} Änderungen an der Familienliste`);
  if(erst){ save("ferst", false); toast("👨‍👩‍👧 Familienliste verbunden"); }
  fVergleiche(); fSenden();
}
let fKette = Promise.resolve();
function fVerbinden(){
  if(!familie || fQuelle || document.visibilityState === "hidden") return;
  fErst = load("ferst", false); fSetze("wartet");
  const q = fQuelle = new EventSource(`${DB_URL}/einkauf/${familie.id}/e.json`);
  const nimm = ev => { let m; try{ m = JSON.parse(ev.data); }catch(e){ return; } if(!m || typeof m.path !== "string") return; fSetze("live");
    const weg = m.path.split("/").filter(Boolean);
    fKette = fKette.then(() => weg.length === 0 ? fEmpfangen(m.data, ev.type === "put") : weg.length === 1 ? fEmpfangen({[weg[0]]: m.data}, false) : null).catch(() => {}); };
  q.addEventListener("put", nimm); q.addEventListener("patch", nimm);
  q.addEventListener("cancel", () => { fTrennen(); fSetze("gesperrt"); });
  q.onerror = () => { if(q !== fQuelle) return;
    if(q.readyState === EventSource.CLOSED){ fTrennen();
      // Unterscheiden: kein Netz oder Datenbank noch nicht freigeschaltet
      fetch(`${DB_URL}/einkauf/${familie.id}/e.json?shallow=true`).then(r => { if(r.status === 401 || r.status === 403) fSetze("gesperrt"); else setTimeout(fVerbinden, 10000); }).catch(() => { fSetze("wartet"); setTimeout(fVerbinden, 20000); });
    } else fSetze("wartet"); };
}
function fTrennen(){ if(fQuelle){ fQuelle.close(); fQuelle = null; } }
function fStart(f, erst){
  fTrennen(); clearTimeout(fTimer); familie = f; fKey = null; fErst = erst; save("familie", f); save("ferst", erst); save("fsnap", {});
  if(!erst) fVergleiche(); fVerbinden(); renderFamilie();
}
function fVerlassen(){ fTrennen(); clearTimeout(fTimer); familie = null; fKey = null; fErst = false; save("familie", null); save("fsnap", {}); save("ferst", false); fStatus = "aus"; renderFamilie(); renderAll(); }
const fName = s => String(s || "").trim().slice(0, 20);
function fEinladen(){
  const link = location.origin + location.pathname + `#familie=${familie.id}.${familie.key}`;
  teilen("Familienliste", "🛒 Komm in unsere gemeinsame Einkaufsliste. Link öffnen, Namen eintragen, fertig:\n" + link, "Einladung kopiert – jetzt in WhatsApp einfügen");
}
const F_TXT = {live:"🟢 Verbunden – Änderungen sind sofort bei allen", wartet:"🟠 Warte auf Verbindung. Änderungen werden nachgereicht.", gesperrt:"🔒 Die Datenbank ist noch nicht freigeschaltet. Deine Liste funktioniert weiter, nur ohne Abgleich.", aus:""};
function renderFamilie(){
  const b = $("#famBox"); if(!b) return;
  if(b.contains(document.activeElement) && document.activeElement.tagName === "INPUT") { const st = $("#famStatus"); if(st) st.textContent = F_TXT[fStatus]; return; }
  b.innerHTML = familie ? `<div id="famStatus" class="note" style="font-size:.9rem">${F_TXT[fStatus]}</div><div class="note" style="margin-top:4px">Du bist dabei als <b>${esc(familie.name || "ohne Namen")}</b>.</div>
      <div class="row-actions"><button class="btn" id="famEin">📤 Familie einladen</button><button class="btn ghost" id="famAus">Verlassen</button></div>`
    : `<div class="note" style="font-size:.9rem">Alle sehen dieselbe Liste. Hakt einer etwas ab, sehen es die anderen sofort. Eure Einträge sind verschlüsselt, lesen kann sie nur, wer den Einladungslink hat.</div>
      <input class="field" id="famName" placeholder="Dein Name" maxlength="20" style="margin-top:10px" autocomplete="given-name"><div class="row-actions"><button class="btn" id="famNeu">Familienliste starten</button></div>`;
  $("#famPunkt").textContent = !familie ? "" : fStatus === "live" ? " · 👨‍👩‍👧 live" : " · 👨‍👩‍👧 wartet";
}
$("#famBox").addEventListener("click", e => {
  if(e.target.id === "famNeu"){ const n = fName($("#famName").value); if(!n){ toast("Bitte erst deinen Namen eintragen"); $("#famName").focus(); return; } document.activeElement.blur(); fStart({id: zufall(24), key: zufall(32), name: n}, false); toast("👨‍👩‍👧 Familienliste gestartet – jetzt einladen"); }
  else if(e.target.id === "famEin") fEinladen();
  else if(e.target.id === "famAus"){ if(e.target.dataset.sicher){ fVerlassen(); toast("Familienliste verlassen. Deine Einträge bleiben hier."); } else { e.target.dataset.sicher = 1; e.target.textContent = "Wirklich verlassen?"; } }
});
function checkFamilie(){
  if(!location.hash.startsWith("#familie=")) return false;
  const m = location.hash.match(/^#familie=([A-Za-z0-9_-]{32})\.([A-Za-z0-9_-]{43})$/);
  history.replaceState(null, "", location.pathname);
  if(!m){ toast("⚠️ Der Einladungslink ist unvollständig – bitte noch einmal schicken lassen"); return true; }
  if(familie && familie.id === m[1]){ toast("Du bist schon in dieser Familienliste"); return true; }
  $("#importBanner").innerHTML = `<div class="banner"><b>👨‍👩‍👧 Einladung zur Familienliste</b><div class="note" style="margin:4px 0 8px">Deine Einträge kommen mit dazu.${familie ? " Deine bisherige Familienliste verlässt du dabei." : ""}</div><input class="field" id="beiName" placeholder="Dein Name" maxlength="20" value="${esc(familie ? familie.name : "")}" autocomplete="given-name">
    <div class="row-actions"><button class="btn" id="beiJa">Mitmachen</button><button class="btn ghost" id="beiNein">Nein danke</button></div></div>`;
  $("#beiJa").onclick = () => { const n = fName($("#beiName").value); if(!n){ toast("Bitte erst deinen Namen eintragen"); return; } $("#importBanner").innerHTML = ""; fStart({id: m[1], key: m[2], name: n}, true); };
  $("#beiNein").onclick = () => { $("#importBanner").innerHTML = ""; };
  return true;
}
window.addEventListener("online", () => { fVerbinden(); fSenden(); });

/* ---------- Sicherung als Datei ---------- */
function renderSicherung(){ const d = load("gesichert", null); $("#sichStand").textContent = d ? `Letzte Sicherung: ${datum(d)}` : "Noch nie gesichert."; }
$("#sichRaus").onclick = () => {
  const daten = {app: "bayazit-einkauf", stand: new Date().toISOString(), liste, vorrat, maerkte: meineMaerkte, alarme, familie};
  const a = document.createElement("a"), u = URL.createObjectURL(new Blob([JSON.stringify(daten, null, 1)], {type: "application/json"}));
  a.href = u; a.download = `Einkauf-Sicherung-${heute()}.json`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 10000);
  save("gesichert", heute()); renderSicherung(); toast("💾 Sicherung gespeichert (Ordner Downloads)");
};
$("#sichRein").onclick = () => $("#sichDatei").click();
$("#sichDatei").addEventListener("change", async e => {
  const f = e.target.files[0]; e.target.value = ""; if(!f) return;
  let d = null; try{ if(f.size < 5e6) d = JSON.parse(await f.text()); }catch(err){}
  if(!d || d.app !== "bayazit-einkauf" || !Array.isArray(d.liste) || !Array.isArray(d.vorrat)){ toast("⚠️ Das ist keine Einkauf-Sicherung"); return; }
  const li = d.liste.map(x => { const p = fPruefen(x); return p && {id: uid(), ...p}; }).filter(Boolean).slice(0, 500);
  const n0 = (x, s) => { const n = Number(x); return isFinite(n) && n >= 0 && n < 100000 ? r1(n) : s; };
  const vo = d.vorrat.filter(v => v && typeof v.name === "string" && v.name.trim()).slice(0, 1000).map(v => ({id: uid(), name: v.name.trim().slice(0, 80), bestand: n0(v.bestand, 1), soll: n0(v.soll, 1), einheit: VEINHEITEN.includes(v.einheit) ? v.einheit : "", marke: typeof v.marke === "string" ? v.marke.slice(0, 60) : "", ...(KATS.some(k => k.id === v.kat) ? {kat: v.kat} : {}), ...(/^\d{8,14}$/.test(v.code || "") ? {code: v.code} : {}), ...(safeImg(v.bild) ? {bild: v.bild} : {}), ...(v.prio === true ? {prio: true} : {}), produkt: erkenne(v.name + " " + (v.marke || ""), v.code, null) || null}));
  $("#sichFrage").innerHTML = `<div class="banner" style="margin-top:12px"><b>Sicherung${d.stand ? ` vom ${esc(datum(isoDay(new Date(d.stand))))}` : ""} einspielen?</b><div class="note" style="margin:4px 0 8px">${li.length} Einträge auf der Liste, ${vo.length} im Vorrat. Das ersetzt, was jetzt auf diesem Handy steht.</div><div class="row-actions"><button class="btn" id="sichJa">Einspielen</button><button class="btn ghost" id="sichNein">Abbrechen</button></div></div>`;
  $("#sichNein").onclick = () => { $("#sichFrage").innerHTML = ""; };
  $("#sichJa").onclick = () => {
    const fam = fOk(d.familie) ? {id: d.familie.id, key: d.familie.key, name: fName(d.familie.name)} : null;
    // Erst abmelden, damit das Ersetzen nicht bei der Familie als Löschen ankommt
    if(familie) fVerlassen();
    liste = li; vorrat = vo; saveRoh("liste", liste); save("vorrat", vorrat);
    if(Array.isArray(d.maerkte)){ const m = d.maerkte.filter(id => MAERKTE.some(x => x.id === id)); if(m.length){ meineMaerkte = m; save("maerkte", m); } }
    alarme = {}; if(d.alarme && typeof d.alarme === "object") for(const [k, a] of Object.entries(d.alarme)) if(produkt(k) && a && zahlEin(a.preis)) alarme[k] = {preis: zahlEin(a.preis), je: JE_TXT[a.je] ? a.je : "", claude: a.claude === true};
    save("alarme", alarme); $("#sichFrage").innerHTML = ""; if(fam) fStart(fam, "wieder"); renderAll(); toast("✓ Sicherung eingespielt");
  };
});

/* ---------- Farbschema ---------- */
const THEMEN = [["auto","◐ Auto"],["hell","☀ Hell"],["dunkel","☾ Dunkel"],["mitternacht","✦ Mitternacht"],["grau","▣ Grau"],["schwarz","● Schwarz"],["sepia","❖ Sepia"]];
function renderThema(){ const t = THEMA.lies(); $("#themen").innerHTML = THEMEN.map(([k, n]) => `<button data-t="${k}" class="${t === k ? "on" : ""}" aria-pressed="${t === k}">${n}</button>`).join(""); }
$("#themen").addEventListener("click", e => { const b = e.target.closest("button[data-t]"); if(!b) return; save("thema", b.dataset.t); THEMA.setze(b.dataset.t); renderThema(); });
renderThema(); renderFamilie(); renderSicherung();

/* ---------- Zurück zur Kompass-Startseite: nur wenn von dort geöffnet ---------- */
try{
  if(new URLSearchParams(location.search).get("from") === "start" || document.referrer.includes("start.kompassapps.de")) sessionStorage.setItem("einkauf.vonStart", "1");
  if(sessionStorage.getItem("einkauf.vonStart")) $("#zurStart").hidden = false;
}catch(e){}

/* ---------- App ist zweimal offen (Browser und Startbildschirm): Stand übernehmen statt überschreiben ---------- */
window.addEventListener("storage", e => {
  if(e.key === "einkauf.liste"){ const l = load("liste", []); if(Array.isArray(l)) liste = l; }
  else if(e.key === "einkauf.vorrat"){ const l = load("vorrat", []); if(Array.isArray(l)) vorrat = l; }
  else if(e.key === "einkauf.familie"){ const f = load("familie", null); fTrennen(); familie = fOk(f) ? f : null; fKey = null; fStatus = "aus"; fVerbinden(); renderFamilie(); return; }
  else if(e.key === "einkauf.thema"){ THEMA.setze(THEMA.lies()); renderThema(); return; }
  else return;
  if(!editId && !vorratEditId) renderAll();
});

// Produktfoto nicht ladbar (z. B. ohne Empfang): Symbol statt kaputtem Bild
document.addEventListener("error", e => { const im = e.target; if(im && im.matches && im.matches(".tile img")) im.replaceWith("🛍️"); }, true);

init();
if("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
setTimeout(aufUpdatePruefen, 800);
document.addEventListener("visibilitychange", () => {
  if(document.visibilityState !== "visible"){ fTrennen(); return; }
  // Änderungen aus einem anderen offenen Fenster übernehmen, solange nichts bearbeitet wird
  if(!editId && !vorratEditId){ const l = load("liste", null), v = load("vorrat", null); if(Array.isArray(l)) liste = l; if(Array.isArray(v)) vorrat = v; renderAll(); }
  fVerbinden(); fSenden(); aufUpdatePruefen();
});

// Produktbild groß anzeigen (Tippen auf das Bild)
const grossBild = u => u.replace(/\.(100|200|400)\.jpg$/, ".full.jpg");
function zeigeBild(src){
  const z = $("#zoom"), im = $("#zoomImg");
  z.classList.remove("gross"); im.onerror = null; im.src = src;
  const g = grossBild(src);
  if(g !== src){ const pre = new Image(); pre.onload = () => { if(z.classList.contains("on")) im.src = g; }; pre.src = g; }
  if(!z.classList.contains("on")) ebeneAuf("zoom");
  z.classList.add("on"); z.scrollTo(0, 0);
}
function schliesseBild(zurueck){
  const z = $("#zoom"); if(!z.classList.contains("on")) return;
  z.classList.remove("on", "gross");
  if(zurueck) ebeneZu();
}
document.addEventListener("click", e => {
  const im = e.target.closest(".tile img"); if(!im || !safeImg(im.getAttribute("src"))) return;
  e.preventDefault(); e.stopPropagation();
  zeigeBild(im.getAttribute("src"));
}, true);
$("#zoom").addEventListener("click", e => {
  if(e.target.id === "zoomImg"){ $("#zoom").classList.toggle("gross"); return; }
  schliesseBild(true);
});
document.addEventListener("keydown", e => { if(e.key === "Escape") schliesseBild(true); });
