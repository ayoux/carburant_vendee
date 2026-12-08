#!/usr/bin/env python3
"""Télécharge les flux officiels (prix-carburants.gouv.fr), garde les départements voulus
et historise les prix.   Usage : update.py [instantane|jour|annee] [AAAAMMJJ | AAAA]
Aucune dépendance : bibliothèque standard uniquement."""
import json, os, sys, tempfile, time, urllib.request, zipfile
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path

BASE = "https://donnees.roulez-eco.fr/opendata"
DEPTS = [d.strip() for d in os.environ.get("DEPARTEMENTS", "85").split(",") if d.strip()]
ROOT = Path(__file__).resolve().parent.parent
DATA, HIST = ROOT / "data", ROOT / "data" / "history"
FUELS = {"Gazole", "SP95", "SP98", "E10", "E85", "GPLc"}
# Contrôle des coordonnées : emprise de la Vendée, sinon France métropolitaine
BBOX = (46.2, 47.1, -2.4, -0.4) if DEPTS == ["85"] else (41.0, 51.5, -5.5, 10.0)


def log(*a):
    print(*a, file=sys.stderr, flush=True)


def read_json(path, default):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


def write_json(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(path)  # écriture atomique : jamais de fichier à moitié écrit


def download(url, tries=3):
    for i in range(1, tries + 1):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "carburants-vendee (GitHub Actions)"})
            with urllib.request.urlopen(req, timeout=180) as r, tempfile.NamedTemporaryFile(delete=False, suffix=".zip") as tmp:
                while chunk := r.read(1 << 20):
                    tmp.write(chunk)
            return tmp.name
        except Exception as e:
            log(f"Téléchargement {url} : tentative {i}/{tries} échouée ({e})")
            time.sleep(5 * i)
    return None


def num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def coord(v):
    x = num(v)
    return None if x is None else (x / 100000 if abs(x) > 1000 else x)  # source : degrés x 100000


def iso(s):
    return (s or "").strip().replace(" ", "T") or None


def station(el, cp, lat, lon, now):
    recs = []
    for p in el.findall("prix"):
        nom, v, maj = p.get("nom"), num(p.get("valeur")), iso(p.get("maj"))
        if v and v > 10:
            v /= 1000  # anciennes archives : prix en millièmes d'euro
        if nom in FUELS and maj and v and 0.3 < v < 5:
            recs.append((nom, maj, round(v, 3)))
    cur = {}
    for nom, maj, v in sorted(recs, key=lambda r: r[1]):
        cur[nom] = {"v": v, "maj": maj}  # le relevé le plus récent l'emporte
    rupt = {}
    for r in el.findall("rupture"):
        nom = r.get("nom") or r.get("fuel")
        if nom in FUELS and not (r.get("fin") or "").strip():  # rupture en cours uniquement
            rupt[nom] = iso(r.get("debut"))
    ferme, f = None, el.find("fermeture")
    if f is not None and (f.get("type") or f.get("debut")):
        t, fin = (f.get("type") or "").lower(), iso(f.get("fin"))
        if t.startswith("d") or not fin or fin > now:
            ferme = {"type": t, "debut": iso(f.get("debut")), "fin": fin}
    h = el.find("horaires")
    st = {"id": el.get("id"), "lat": round(lat, 5), "lon": round(lon, 5), "cp": cp, "pop": el.get("pop"),
          "adresse": (el.findtext("adresse") or "").strip(), "ville": (el.findtext("ville") or "").strip(),
          "auto24": h is not None and h.get("automate-24-24") == "1",
          "prix": cur, "rupture": rupt, "ferme": ferme}
    return st, recs


def parse(zpath, now):
    """Génère (station, relevés) pour chaque point de vente des départements voulus."""
    with zipfile.ZipFile(zpath) as z:
        name = next(n for n in z.namelist() if n.lower().endswith(".xml"))
        with z.open(name) as f:  # lecture en flux : les archives annuelles sont volumineuses
            for _, el in ET.iterparse(f):
                if el.tag != "pdv":
                    continue
                cp = (el.get("cp") or "").strip().zfill(5)
                if cp[:2] in DEPTS:  # filtre administratif : code postal, puis contrôle GPS
                    lat, lon = coord(el.get("latitude")), coord(el.get("longitude"))
                    if lat is None or lon is None or not (BBOX[0] <= lat <= BBOX[1] and BBOX[2] <= lon <= BBOX[3]):
                        log(f"Station {el.get('id')} ignorée : coordonnées invalides ({lat}, {lon})")
                    else:
                        yield station(el, cp, lat, lon, now)
                el.clear()


def merge(series, recs):
    """Série triée, sans doublon, sans faux changement (un prix identique n'ajoute rien)."""
    d = {ts: v for ts, v in series}
    d.update(recs)
    out = []
    for ts in sorted(d):
        if not out or out[-1][1] != d[ts]:
            out.append([ts, d[ts]])
    return out


def update_history(updates):
    n = 0
    for sid, fuels in updates.items():
        p = HIST / f"{sid}.json"
        h = read_json(p, {"id": sid, "series": {}})  # JSON corrompu : erreur, rien n'est écrasé
        new = {k: merge(h["series"].get(k, []), r) for k, r in fuels.items()}
        if any(new[k] != h["series"].get(k) for k in new):
            h["series"].update(new)
            h["since"] = min(s[0][0] for s in h["series"].values() if s)
            write_json(p, h)
            n += 1
    return n


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else "instantane"
    arg = sys.argv[2] if len(sys.argv) > 2 else ""
    urls = {"instantane": [f"{BASE}/instantane_ruptures", f"{BASE}/instantane"],
            "jour": [f"{BASE}/jour" + (f"/{arg}" if arg else "")],
            "annee": [f"{BASE}/annee" + (f"/{arg}" if arg else "")]}.get(mode)
    if not urls:
        sys.exit("Mode inconnu : instantane, jour ou annee")
    zpath = next((p for p in map(download, urls) if p), None)
    if not zpath:
        sys.exit("Échec du téléchargement : données existantes conservées.")
    now = datetime.now(timezone.utc).replace(microsecond=0)
    stations, updates = {}, {}
    try:
        for st, recs in parse(zpath, now.strftime("%Y-%m-%dT%H:%M:%S")):
            stations[st["id"]] = st
            for nom, maj, v in recs:
                updates.setdefault(st["id"], {}).setdefault(nom, []).append((maj, v))
    except (zipfile.BadZipFile, ET.ParseError, StopIteration) as e:
        sys.exit(f"Fichier illisible ({e}) : données existantes conservées.")
    finally:
        os.unlink(zpath)

    old = read_json(DATA / "stations.json", {"stations": []})["stations"]
    if mode == "instantane" and (not stations or len(stations) < 0.5 * len(old)):
        sys.exit(f"Flux suspect ({len(stations)} stations contre {len(old)}) : rien n'est modifié.")

    changed = update_history(updates)
    if mode == "instantane":  # seul le flux instantané est complet : lui seul alimente la carte
        new = sorted(stations.values(), key=lambda s: s["id"])
        if new != old:
            write_json(DATA / "stations.json", {"stations": new})
            changed += 1
    meta = read_json(DATA / "meta.json", {})
    last = datetime.fromisoformat(meta["last_success"]) if meta.get("last_success") else None
    if changed or not last or (now - last).total_seconds() > 6 * 3600:
        meta.update(departements=DEPTS, last_success=now.isoformat())
        if changed:
            meta["last_change"] = now.isoformat()
        meta.setdefault("collecte_depuis", now.isoformat())
        write_json(DATA / "meta.json", meta)
    log(f"{mode} : {len(stations)} stations lues, {changed} fichier(s) mis à jour.")


if __name__ == "__main__":
    main()
