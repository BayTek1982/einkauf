"""Holt neue Produktwünsche aus der App (ntfy.sh-Kanal) und schreibt sie nach data/wuensche.json."""
import json, re, urllib.request, datetime, os

KANAL = "kompassapps-einkauf-38fb2649f869a822"
DATEI = "data/wuensche.json"

try:
    daten = json.load(open(DATEI, encoding="utf-8"))
except Exception:
    daten = {"letzte_id": "", "wuensche": []}

since = daten.get("letzte_id") or "12h"
url = f"https://ntfy.sh/{KANAL}/json?poll=1&since={since}"
with urllib.request.urlopen(url, timeout=30) as r:
    zeilen = r.read().decode("utf-8").splitlines()

# Preisalarme: nur bekannte Produkte, eine Zahl als Preis, höchstens 60 Stück
try:
    alarme = json.load(open("data/alarme.json", encoding="utf-8"))
except Exception:
    alarme = {"alarme": []}
PRODUKTE = {p["id"] for p in json.load(open("data/produkte.json", encoding="utf-8"))["produkte"]}


def alarm(w, zeit):
    pid = w.get("alarm")
    if not isinstance(pid, str) or pid not in PRODUKTE:
        return
    try:
        preis = round(float(w.get("p", 0)), 2)
    except (TypeError, ValueError):
        return
    if not 0 <= preis < 1000:
        return
    je = w.get("j") if w.get("j") in ("kg", "l", "wl", "rolle", "stück", "beutel") else ""
    rest = [a for a in alarme["alarme"] if a["produkt"] != pid]
    if preis > 0:
        rest.append({"produkt": pid, "preis": preis, "je": je, "seit": zeit[:10], "gemeldet": []})
    alarme["alarme"] = rest[-60:]


offen = {(w.get("text", "").lower(), w.get("code", "")) for w in daten["wuensche"]}
neu = 0
for z in zeilen:
    try:
        m = json.loads(z)
    except Exception:
        continue
    if m.get("event") != "message":
        continue
    daten["letzte_id"] = m.get("id", daten.get("letzte_id"))
    try:
        w = json.loads(m.get("message", ""))
    except Exception:
        continue
    if not isinstance(w, dict):
        continue
    if "alarm" in w:
        alarm(w, datetime.datetime.fromtimestamp(m.get("time", 0), datetime.timezone.utc).isoformat())
        continue
    text = str(w.get("t", "")).strip()[:80]
    marke = str(w.get("b", "")).strip()[:60]
    code = re.sub(r"\D", "", str(w.get("c", "")))[:14]
    if not text or len(text) < 2:
        continue
    key = (text.lower(), code)
    if key in offen:
        continue
    offen.add(key)
    zeit = datetime.datetime.fromtimestamp(m.get("time", 0), datetime.timezone.utc).isoformat()
    daten["wuensche"].append({"id": m.get("id"), "zeit": zeit, "text": text, "marke": marke, "code": code, "status": "offen"})
    neu += 1
    if neu >= 30:
        break

daten["wuensche"] = daten["wuensche"][-300:]
with open(DATEI, "w", encoding="utf-8") as f:
    json.dump(daten, f, ensure_ascii=False, indent=2)
    f.write("\n")
with open("data/alarme.json", "w", encoding="utf-8") as f:
    json.dump(alarme, f, ensure_ascii=False, indent=2)
    f.write("\n")
print(f"{neu} neue Wünsche")
