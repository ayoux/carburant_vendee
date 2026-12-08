"use strict";
const FUELS = {Gazole: "Gazole", E10: "SP95-E10", SP95: "SP95", SP98: "SP98", E85: "E85", GPLc: "GPLc"};
const COL = {Gazole: "#1f5fbf", E10: "#1e9e6a", SP95: "#d98a12", SP98: "#7b4fc2", E85: "#c2417a", GPLc: "#5b6b78"};
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const titre = s => (s || "").toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
const eur = v => v.toFixed(3).replace(".", ",") + " €";
const dt = s => s ? new Date(s).toLocaleString("fr-FR", {day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit"}) : "—";
const dj = s => new Date(s).toLocaleDateString("fr-FR", {day: "numeric", month: "long", year: "numeric"});
const getJSON = async u => { const r = await fetch(u, {cache: "no-cache"}); if (!r.ok) throw new Error(`${u} (${r.status})`); return r.json(); };
let S = [], meta = {}, map, cluster, chart, cur, markers = {}, first = true;

const rup = (s, k) => k in s.rupture;
const ok = (s, k) => s.prix[k] && !s.ferme && !rup(s, k);
const etat = (s, k) => s.ferme ? "Station fermée" : rup(s, k) ? "Rupture" + (s.rupture[k] ? " depuis le " + dt(s.rupture[k]) : "") : "Disponible";
const prixRows = s => Object.entries(FUELS).filter(([k]) => s.prix[k] || rup(s, k)).map(([k, n]) => {
  const p = s.prix[k];
  return `<tr><td>${n}</td><td><b>${p ? eur(p.v) : "—"}</b></td><td><span class="sub">${p ? dt(p.maj) : ""}</span><span class="${ok(s, k) ? "ok" : "warn"}">${etat(s, k)}</span></td></tr>`;
}).join("");
const popup = s => `<div class="pop"><strong>${esc(titre(s.ville))}</strong><br>${esc(titre(s.adresse))}
  <table>${prixRows(s)}</table><button class="primary" data-fiche="${esc(s.id)}">Fiche détaillée et historique</button></div>`;

async function init() {
  $("#fuel").innerHTML = Object.entries(FUELS).map(([k, n]) => `<option value="${k}">${n}</option>`).join("");
  map = L.map("map").setView([46.67, -1.43], 9);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {maxZoom: 19, attribution: "© OpenStreetMap"}).addTo(map);
  cluster = L.markerClusterGroup({maxClusterRadius: 48, iconCreateFunction: c => {
    const ms = c.getAllChildMarkers(), p = Math.min(...ms.map(m => m.options.price || Infinity));
    return L.divIcon({className: "", iconSize: [46, 46], html: `<div class="cl"><b>${isFinite(p) ? p.toFixed(2).replace(".", ",") : "–"}</b><small>${ms.length}</small></div>`});
  }}).addTo(map);
  try {
    [meta, S] = await Promise.all([getJSON("data/meta.json"), getJSON("data/stations.json").then(d => d.stations)]);
  } catch (e) { $("#maj").textContent = "Données indisponibles : " + e.message; return; }
  if (!S.length) { $("#maj").textContent = "Aucune donnée pour l'instant : lancez le workflow « Mise à jour des prix » (voir README)."; return; }
  const villes = [...new Set(S.map(s => s.ville))].sort((a, b) => a.localeCompare(b, "fr"));
  $("#ville").innerHTML += villes.map(v => `<option value="${esc(v)}">${esc(titre(v))}</option>`).join("");
  const last = S.flatMap(s => Object.values(s.prix)).map(p => p.maj).sort().pop();
  $("#maj").innerHTML = `Dernière vérification enregistrée : ${dt(meta.last_success)}<br>Dernier prix modifié : ${dt(last)}`;
  $("#maj").classList.toggle("warn", Date.now() - new Date(meta.last_success) > 36 * 3600e3);
  render();
}

function filtered(f) {
  const v = $("#ville").value, q = $("#q").value.trim().toLowerCase(), a = parseFloat($("#pmin").value), b = parseFloat($("#pmax").value);
  return S.filter(s => {
    const p = s.prix[f];
    if (v && s.ville !== v) return false;
    if (q && !`${s.adresse} ${s.ville} ${s.cp}`.toLowerCase().includes(q)) return false;
    if ($("#propose").checked && !p) return false;
    if ($("#dispo").checked && !ok(s, f)) return false;
    if (p ? (a > p.v || b < p.v) : (!isNaN(a) || !isNaN(b))) return false;
    return true;
  });
}

function render() {
  const f = $("#fuel").value, list = filtered(f);
  const v = list.filter(s => ok(s, f)).map(s => s.prix[f].v).sort((a, b) => a - b);
  const lo = v[Math.floor(v.length / 3)], hi = v[Math.floor(2 * v.length / 3)];
  const cls = s => !ok(s, f) ? "out" : s.prix[f].v <= lo ? "cheap" : s.prix[f].v >= hi ? "dear" : "mid";
  cluster.clearLayers(); markers = {};
  list.forEach(s => {
    const p = s.prix[f];
    const icon = L.divIcon({className: "", iconSize: [56, 24], iconAnchor: [28, 12],
      html: `<span class="pin ${cls(s)}">${p ? p.v.toFixed(3).replace(".", ",") : "–"}</span>`});
    const m = L.marker([s.lat, s.lon], {icon, price: ok(s, f) ? p.v : undefined, title: titre(s.ville)}).bindPopup(() => popup(s));
    markers[s.id] = m; cluster.addLayer(m);
  });
  const byVille = $("#tri").value === "ville";
  const rows = list.slice().sort(byVille
    ? (a, b) => a.ville.localeCompare(b.ville, "fr") || a.adresse.localeCompare(b.adresse, "fr")
    : (a, b) => (!!ok(b, f) - !!ok(a, f)) || ((a.prix[f]?.v ?? 9) - (b.prix[f]?.v ?? 9)));
  $("#nb").textContent = `${byVille ? "Stations par commune" : "Classement par prix"} (${list.length})`;
  $("#liste").innerHTML = rows.slice(0, 100).map(s => `<li><button data-id="${esc(s.id)}"><span class="tag ${cls(s)}">${s.prix[f] ? eur(s.prix[f].v) : "—"}</span>
    <span><strong>${esc(titre(s.ville))}</strong><small>${esc(titre(s.adresse))}</small></span></button></li>`).join("");
  if (first && list.length) { map.fitBounds(L.latLngBounds(S.map(s => [s.lat, s.lon])).pad(0.05)); first = false; }
  stats();
}

function stats() {
  const rows = Object.entries(FUELS).map(([k, n]) => {
    const v = S.filter(s => ok(s, k)).map(s => s.prix[k].v);
    if (!v.length) return "";
    return `<tr data-fuel="${k}" class="${$("#fuel").value === k ? "on" : ""}"><td>${n}</td><td>${eur(Math.min(...v))}</td><td>${eur(v.reduce((a, b) => a + b) / v.length)}</td><td>${v.length}</td></tr>`;
  }).join("");
  $("#stats").innerHTML = `<table><thead><tr><th>Carburant</th><th>Plus bas</th><th>Moyenne</th><th>Stations</th></tr></thead><tbody>${rows}</tbody></table>`;
}

async function openFiche(id) {
  const s = S.find(x => x.id === id); if (!s) return;
  map.closePopup(); $("#fiche").hidden = false;
  $("#info").innerHTML = `<h2>${esc(titre(s.ville))}</h2><p>${esc(titre(s.adresse))}, ${esc(s.cp)} ${esc(titre(s.ville))}</p>
    ${s.ferme ? `<p class="warn">Station fermée ${s.ferme.type.startsWith("d") ? "définitivement" : "temporairement"}.</p>` : ""}
    <dl><dt>Identifiant</dt><dd>${esc(s.id)}</dd><dt>Coordonnées</dt><dd>${s.lat}, ${s.lon}</dd>
    <dt>Enseigne</dt><dd>Non fournie par la source officielle</dd>
    <dt>Accès</dt><dd>${s.pop === "A" ? "Autoroute" : "Route"}${s.auto24 ? ", automate 24h/24" : ""}</dd></dl>`;
  $("#prices").innerHTML = `<h3>Prix actuels</h3><table><thead><tr><th>Carburant</th><th>Prix</th><th>Mise à jour et état</th></tr></thead><tbody>${prixRows(s)}</tbody></table>`;
  let h;
  try { h = await getJSON(`data/history/${encodeURIComponent(id)}.json`); } catch { h = {series: {}}; }
  const keys = Object.keys(FUELS).filter(k => h.series[k]?.length);
  const sel = $("#fuel").value;
  cur = {s, h, days: 0, fuels: new Set(keys.includes(sel) ? [sel] : keys.slice(0, 1))};
  draw();
}

function draw() {
  const {h} = cur, now = Date.now(), start = cur.days ? now - cur.days * 864e5 : 0;
  const keys = Object.keys(FUELS).filter(k => h.series[k]?.length), notes = [];
  $("#chips").innerHTML = keys.map(k => `<label><input type="checkbox" data-chip="${k}" ${cur.fuels.has(k) ? "checked" : ""}><i style="background:${COL[k]}"></i>${FUELS[k]}</label>`).join("");
  document.querySelectorAll("[data-days]").forEach(b => b.classList.toggle("on", +b.dataset.days === cur.days));
  const sets = keys.filter(k => cur.fuels.has(k)).map(k => {
    const all = h.series[k].map(([t, v]) => ({x: new Date(t).getTime(), y: v}));
    const i = all.findLastIndex(p => p.x < start), data = all.filter((p, j) => p.x >= start || j === i);
    if (!data.some(p => p.x >= start)) { const l = all.at(-1); notes.push(`${FUELS[k]} : aucun relevé sur la période, dernier prix connu ${eur(l.y)} (${dj(l.x)}).`); }
    return {label: FUELS[k], data, borderColor: COL[k], backgroundColor: COL[k], stepped: "after", pointRadius: 3, borderWidth: 2};
  });
  $("#chartmsg").textContent = notes.join(" ") || (keys.length && !sets.length ? "Cochez un carburant pour afficher son historique." : "");
  $("#since").textContent = h.since ? `Relevés conservés depuis le ${dj(h.since)}. Aucun historique n'est disponible avant cette date.` : "Aucun historique enregistré pour cette station pour le moment.";
  chart?.destroy(); chart = null;
  if (!sets.length) return;
  chart = new Chart($("#chart"), {type: "line", data: {datasets: sets}, options: {
    responsive: true, maintainAspectRatio: false, parsing: false, animation: false,
    interaction: {mode: "nearest", intersect: false},
    scales: {x: {type: "linear", min: start || undefined, max: now, ticks: {maxTicksLimit: 6, callback: v => new Date(v).toLocaleDateString("fr-FR", {day: "numeric", month: "short"})}},
             y: {title: {display: true, text: "€/L"}, ticks: {callback: v => v.toFixed(2)}}},
    plugins: {tooltip: {callbacks: {title: i => dt(i[0].parsed.x), label: c => `${c.dataset.label} : ${eur(c.parsed.y)}`}}}}});
}

document.addEventListener("input", e => { if (e.target.closest("#filters")) render(); });
document.addEventListener("change", e => {
  const c = e.target.closest("[data-chip]");
  if (c) { c.checked ? cur.fuels.add(c.dataset.chip) : cur.fuels.delete(c.dataset.chip); draw(); }
});
document.addEventListener("click", e => {
  const t = e.target, f = t.closest("[data-fiche]"), k = t.closest("[data-fuel]"), li = t.closest("[data-id]"), d = t.closest("[data-days]");
  if (f) openFiche(f.dataset.fiche);
  else if (k) { $("#fuel").value = k.dataset.fuel; render(); }
  else if (li) { const m = markers[li.dataset.id]; if (m) { cluster.zoomToShowLayer(m, () => m.openPopup()); } openFiche(li.dataset.id); }
  else if (d && cur) { cur.days = +d.dataset.days; draw(); }
  else if (t.closest("#close")) $("#fiche").hidden = true;
});
init();
