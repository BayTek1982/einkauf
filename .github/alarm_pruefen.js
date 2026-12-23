/* Prüft die Preisalarme (data/alarme.json) gegen data/angebote.json und gibt neue Treffer aus.
   Aufruf: TZ=Europe/Berlin node .github/alarm_pruefen.js
   Rechnet mit denselben Funktionen wie die App. Gemeldete Angebote merkt es sich in "gemeldet". */
"use strict";
const fs = require("fs");
const code = fs.readFileSync("app.js", "utf8");
const teil = code.slice(code.indexOf("const TAGE ="), code.indexOf("let MAERKTE ="));
const {vergleich, istDauer, heute, euro, grundpreis, kurz} = new Function(teil + "\nreturn {vergleich, istDauer, heute, euro, grundpreis, kurz};")();
const lies = n => JSON.parse(fs.readFileSync("data/" + n + ".json", "utf8"));
const alarme = lies("alarme"), angebote = lies("angebote").angebote, produkte = lies("produkte").produkte, maerkte = lies("maerkte");
const markt = id => ((Array.isArray(maerkte) ? maerkte : maerkte.maerkte).find(m => m.id === id) || {name: id}).name;
let neu = 0;
for(const a of alarme.alarme){
  a.gemeldet = Array.isArray(a.gemeldet) ? a.gemeldet : [];
  for(const o of angebote){
    if(o.produkt !== a.produkt || o.bis < heute() || istDauer(o)) continue;
    const v = vergleich(o), wert = a.je ? (v && v.je === a.je ? v.wert : null) : o.preis;
    const key = [o.markt, o.von, o.preis].join("|");
    if(wert === null || wert > a.preis + 0.001 || a.gemeldet.includes(key)) continue;
    a.gemeldet.push(key); neu++;
    const p = produkte.find(x => x.id === a.produkt);
    console.log(`🔔 ${p ? p.name : a.produkt} unter Wunschpreis (${euro(a.preis)}${a.je ? "/" + a.je : ""}): ${o.marke ? o.marke + " " : ""}${o.artikel} ${euro(o.preis)}${grundpreis(o) ? ` (${grundpreis(o)})` : ""} bei ${markt(o.markt)}, ${o.von > heute() ? `ab ${kurz(o.von)} ` : ""}bis ${kurz(o.bis)}`);
  }
  a.gemeldet = a.gemeldet.slice(-40);
}
if(neu) fs.writeFileSync("data/alarme.json", JSON.stringify(alarme, null, 2) + "\n");
else console.log("Keine neuen Treffer");
