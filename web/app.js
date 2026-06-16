// JobFinder dashboard front-end
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

let ALL_JOBS = [];      // full result of the last search (unfiltered)
let SHOWN_JOBS = [];    // currently visible after filters (used for export/charts)
const FILTERS = { worktype: "all", location: "any", minChance: 0, minSalary: 0 };

const METRO_TOWNS = ["des moines", "west des moines", "ankeny", "urbandale",
  "johnston", "ames", "clive", "waukee", "altoona", "pella", "council bluffs"];

const KEYWORD_PRESETS = [
  "information security", "security engineer", "soc analyst", "grc analyst",
  "network engineer", "cloud engineer", "data analyst", "data engineer",
  "devops engineer", "it support", "sales engineer",
];

// Domain buckets for the "Matches by Field" donut.
const DOMAINS = [
  { key: "Security", color: "#7b5cff", words: ["security", "soc", "grc", "cyber", "infosec"] },
  { key: "Networking", color: "#ff5db1", words: ["network"] },
  { key: "Data", color: "#25d0c0", words: ["data", "analyst", "analytics"] },
  { key: "Cloud / DevOps", color: "#5b8cff", words: ["cloud", "devops", "sre", "reliability", "aws"] },
  { key: "IT / Support", color: "#ffb648", words: ["it ", "support", "help desk", "helpdesk", "systems", "technician"] },
  { key: "Other", color: "#6b7399", words: [] },
];

const api = {
  async get(p) { const r = await fetch(p); return r.json(); },
  async post(p, body) {
    const r = await fetch(p, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
    return r.json();
  },
};

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg; t.classList.remove("hidden");
  clearTimeout(t._t); t._t = setTimeout(() => t.classList.add("hidden"), 2600);
}

function chanceColor(p) {
  if (p >= 70) return "var(--good)";
  if (p >= 45) return "var(--warn)";
  return "var(--bad)";
}

function domainOf(job) {
  const t = (job.title || "").toLowerCase();
  for (const d of DOMAINS) {
    if (d.key === "Other") continue;
    if (d.words.some((w) => t.includes(w))) return d;
  }
  return DOMAINS[DOMAINS.length - 1];
}

// ---------- Views ----------
function switchView(name) {
  $$(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.view === name));
  $$(".view").forEach((v) => v.classList.add("hidden"));
  $(`#view-${name}`).classList.remove("hidden");
  const titles = {
    matches: ["Job Match Dashboard", "Top roles in Des Moines & remote, ranked by interview chance."],
    profile: ["Profile", "The information used to find and rank jobs for you."],
  };
  $("#viewTitle").textContent = titles[name][0];
  $("#viewSub").textContent = titles[name][1];
  if (name === "profile") loadProfile();
}

// ---------- Job cards ----------
function jobCard(job) {
  const locTag = job.remote
    ? `<span class="tag remote">🌐 Remote</span>`
    : `<span class="tag local">📍 ${escapeHtml(job.location)}</span>`;
  const pros = (job.pros || []).map((p) => `<li>${escapeHtml(p)}</li>`).join("");
  const cons = (job.cons || []).map((c) => `<li>${escapeHtml(c)}</li>`).join("");
  return `
  <div class="card">
    <div class="card-top">
      <div>
        <div class="job-title">${escapeHtml(job.title)}</div>
        <div class="job-meta">
          <span>🏢 ${escapeHtml(job.company)}</span>${locTag}
          <span class="tag">${escapeHtml(job.seniority || "—")}</span>
          <span class="tag">💵 ${escapeHtml(job.salary || "—")}</span>
        </div>
      </div>
      <div class="ring" style="--p:${job.interview_chance}; --ring-color:${chanceColor(job.interview_chance)}">
        <span>${job.interview_chance}%</span>
      </div>
    </div>
    <div class="proscons">
      <div class="pc pros"><h4>✓ Why you fit</h4><ul>${pros}</ul></div>
      <div class="pc cons"><h4>! Watch-outs</h4><ul>${cons}</ul></div>
    </div>
    <div class="card-actions">
      <a class="btn primary" href="${escapeAttr(job.url)}" target="_blank" rel="noopener">🔗 View posting</a>
    </div>
  </div>`;
}

// ---------- Charts (dependency-free SVG) ----------
function donut(el, segments, centerLabel, centerSub) {
  const total = segments.reduce((a, s) => a + s.value, 0);
  if (!total) { el.innerHTML = `<div class="chart-empty">No data</div>`; return; }
  const R = 52, C = 2 * Math.PI * R, cx = 70, cy = 70;
  let offset = 0;
  const arcs = segments.filter((s) => s.value > 0).map((s) => {
    const frac = s.value / total, len = frac * C;
    const seg = `<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="${s.color}"
      stroke-width="16" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-offset}"
      transform="rotate(-90 ${cx} ${cy})" stroke-linecap="butt"></circle>`;
    offset += len; return seg;
  }).join("");
  const legend = segments.map((s) => `
    <div class="legend-row"><span class="legend-dot" style="background:${s.color}"></span>
      ${escapeHtml(s.label)} <b>${s.value}</b></div>`).join("");
  el.innerHTML = `
    <div class="donut-wrap">
      <svg width="140" height="140" viewBox="0 0 140 140">
        <circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="#232a4a" stroke-width="16"></circle>
        ${arcs}
        <text x="${cx}" y="${cy - 2}" text-anchor="middle" class="donut-center">${escapeHtml(String(centerLabel))}</text>
        <text x="${cx}" y="${cy + 14}" text-anchor="middle" class="donut-sub">${escapeHtml(String(centerSub || ""))}</text>
      </svg>
      <div class="legend">${legend}</div>
    </div>`;
}

function barChart(el, bars) {
  const total = bars.reduce((a, b) => a + b.value, 0);
  if (!total) { el.innerHTML = `<div class="chart-empty">No data</div>`; return; }
  const max = Math.max(...bars.map((b) => b.value), 1);
  const W = 460, H = 170, pad = 28, n = bars.length;
  const bw = (W - pad * 2) / n * 0.55, gap = (W - pad * 2) / n;
  const bottom = H - 26;
  const rects = bars.map((b, i) => {
    const h = Math.round((b.value / max) * (bottom - 16));
    const x = pad + i * gap + (gap - bw) / 2, y = bottom - h;
    return `<rect x="${x}" y="${y}" width="${bw}" height="${h}" rx="5" fill="url(#barGrad)"></rect>
      <text x="${x + bw / 2}" y="${y - 6}" text-anchor="middle">${b.value}</text>
      <text x="${x + bw / 2}" y="${bottom + 16}" text-anchor="middle">${escapeHtml(b.label)}</text>`;
  }).join("");
  el.innerHTML = `
    <svg class="bar-svg" width="100%" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">
      <defs><linearGradient id="barGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#25d0c0"/><stop offset="100%" stop-color="#1f8fc9"/>
      </linearGradient></defs>
      <line x1="${pad}" y1="${bottom}" x2="${W - pad}" y2="${bottom}" stroke="#272f54"/>
      ${rects}
    </svg>`;
}

function sparkline(el, values, color) {
  if (!values.length) { el.innerHTML = ""; return; }
  const W = 320, H = 46, max = Math.max(...values, 1), min = Math.min(...values, 0);
  const span = max - min || 1;
  const pts = values.map((v, i) => {
    const x = (i / (values.length - 1 || 1)) * W;
    const y = H - ((v - min) / span) * (H - 6) - 3;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  el.innerHTML = `
    <svg width="100%" height="${H}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
      <polyline points="${pts.join(" ")}" fill="none" stroke="${color}" stroke-width="2.5"/>
      <polygon points="0,${H} ${pts.join(" ")} ${W},${H}" fill="${color}" opacity="0.18"/>
    </svg>`;
}

function renderCharts(jobs) {
  // Donut: by field
  const counts = {};
  jobs.forEach((j) => { const d = domainOf(j); counts[d.key] = (counts[d.key] || 0) + 1; });
  const domainSegs = DOMAINS.filter((d) => counts[d.key])
    .map((d) => ({ label: d.key, value: counts[d.key], color: d.color }));
  donut($("#chartDomain"), domainSegs, jobs.length, "ROLES");

  // Donut: remote vs on-site
  const remote = jobs.filter((j) => j.remote).length;
  donut($("#chartRemote"), [
    { label: "Remote", value: remote, color: "#25d0c0" },
    { label: "On-site", value: jobs.length - remote, color: "#7b5cff" },
  ], jobs.length ? Math.round((remote / jobs.length) * 100) + "%" : "0%", "REMOTE");

  // Bar: interview-chance bands
  const bands = [
    { label: "<60", lo: 0, hi: 60 }, { label: "60s", lo: 60, hi: 70 },
    { label: "70s", lo: 70, hi: 80 }, { label: "80s", lo: 80, hi: 90 },
    { label: "90+", lo: 90, hi: 101 },
  ].map((b) => ({ label: b.label, value: jobs.filter((j) => j.interview_chance >= b.lo && j.interview_chance < b.hi).length, color: "#25d0c0" }));
  barChart($("#chartBands"), bands);
}

// ---------- Filtering ----------
function parseSalary(s) {
  if (!s) return null;
  const hourly = /hr|hour/i.test(s);
  const nums = (String(s).replace(/,/g, "").match(/\d+(\.\d+)?/g) || []).map(Number);
  if (!nums.length) return null;
  let v = nums[0]; if (hourly) v *= 2080; return v;
}

function matchesLocation(job) {
  const loc = FILTERS.location;
  if (loc === "any") return true;
  if (loc === "__metro") return METRO_TOWNS.some((t) => (job.location || "").toLowerCase().includes(t));
  return (job.location || "") === loc;
}

function applyFilters() {
  const shown = ALL_JOBS.filter((j) => {
    if (FILTERS.worktype === "remote" && !j.remote) return false;
    if (FILTERS.worktype === "onsite" && j.remote) return false;
    if (!matchesLocation(j)) return false;
    if ((j.interview_chance || 0) < FILTERS.minChance) return false;
    if (FILTERS.minSalary > 0) {
      const sal = parseSalary(j.salary);
      if (sal !== null && sal < FILTERS.minSalary) return false;
    }
    return true;
  });
  renderCards(shown);
}

function populateLocations(jobs) {
  const sel = $("#locationSel");
  const prev = sel.value;
  const locs = [...new Set(jobs.map((j) => j.location).filter(Boolean))].sort();
  sel.innerHTML =
    `<option value="any">Anywhere</option><option value="__metro">📍 Des Moines metro</option>` +
    locs.map((l) => `<option value="${escapeAttr(l)}">${escapeHtml(l)}</option>`).join("");
  sel.value = [...sel.options].some((o) => o.value === prev) ? prev : "any";
  FILTERS.location = sel.value;
}

function renderCards(jobs) {
  SHOWN_JOBS = jobs;
  $("#cards").innerHTML = jobs.map(jobCard).join("");

  const noResults = jobs.length === 0, noSearch = ALL_JOBS.length === 0;
  $("#emptyMatches").classList.toggle("hidden", !noSearch);
  $("#noFilterMatch").classList.toggle("hidden", noSearch || !noResults);

  const remote = jobs.filter((j) => j.remote).length;
  const local = jobs.length - remote;
  const chances = jobs.map((j) => j.interview_chance || 0);
  const avg = chances.length ? Math.round(chances.reduce((a, b) => a + b, 0) / chances.length) : 0;
  const pct = (n) => (jobs.length ? Math.round((n / jobs.length) * 100) : 0) + "%";

  $("#stMatches").textContent = jobs.length;
  $("#stMatchesSub").textContent = "of " + ALL_JOBS.length;
  $("#stAvg").textContent = avg;
  $("#stRemote").textContent = remote;
  $("#stLocal").textContent = local;
  $("#badgeRemote").textContent = pct(remote);
  $("#badgeLocal").textContent = pct(local);
  $("#showingNote").textContent = noSearch ? "" : `Showing ${jobs.length} of ${ALL_JOBS.length} found`;
  $("#exportBtn").disabled = jobs.length === 0;

  sparkline($("#sparkMatches"), [...chances].reverse(), "#ffffff");
  sparkline($("#sparkAvg"), chances, "#ffffff");
  renderCharts(jobs);
}

async function findJobs() {
  const btn = $("#findBtn");
  btn.disabled = true;
  $("#findLabel").innerHTML = `<span class="spin"></span> Searching…`;
  try {
    const useLive = $("#liveToggle").checked;
    const raw = $("#keywords").value.trim();
    const keywords = raw ? raw.split(",").map((k) => k.trim()).filter(Boolean) : undefined;
    const data = await api.post("/api/search", { use_live: useLive, keywords });
    ALL_JOBS = data.jobs || [];
    populateLocations(ALL_JOBS);
    applyFilters();
    const m = data.meta || {};
    $("#srcStatus").textContent = "Source: " + ((m.sources_used || []).join(", ") || "—");
    toast(`Found ${ALL_JOBS.length} matches`);
  } catch (e) {
    toast("Search failed: " + e.message);
  } finally {
    btn.disabled = false;
    $("#findLabel").textContent = "⚡ Find 20 best jobs";
  }
}

// ---------- Export ----------
function exportCsv() {
  if (!SHOWN_JOBS.length) return;
  const cols = ["interview_chance", "title", "company", "location", "remote", "seniority", "salary", "url"];
  const head = ["interview_chance", "position", "company", "location", "remote", "seniority", "salary", "posting_url"];
  const esc = (v) => `"${String(v == null ? "" : v).replace(/"/g, '""')}"`;
  const rows = SHOWN_JOBS.map((j) => cols.map((c) => esc(c === "interview_chance" ? j[c] + "%" : j[c])).join(","));
  const csv = [head.join(","), ...rows].join("\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = "job_matches.csv"; a.click();
  URL.revokeObjectURL(a.href);
  toast("Exported job_matches.csv");
}

// ---------- Profile ----------
async function loadProfile() {
  const p = await api.get("/api/profile");
  const exp = (p.experience || []).map((e) => `
    <div class="exp-item"><b>${escapeHtml(e.title)}</b> · ${escapeHtml(e.company)}
      <div class="muted small">${escapeHtml(e.location)} · ${escapeHtml(e.dates)}</div></div>`).join("");
  const skills = (p.skills || []).map((s) => `<span class="chip">${escapeHtml(s)}</span>`).join("");
  const locs = (p.preferred_locations || []).map((s) => `<span class="chip">${escapeHtml(s)}</span>`).join("");
  const projects = (p.projects || []).map((pr) => `
    <div class="exp-item"><b>${escapeHtml(pr.name)}</b>
      <div class="muted small">${escapeHtml(pr.context)} · ${escapeHtml(pr.dates)}</div></div>`).join("");
  const linkedin = (p.links && p.links.linkedin) ? ` · ${escapeHtml(p.links.linkedin)}` : "";
  $("#profileCard").innerHTML = `
    <h2>${escapeHtml(p.name)}</h2>
    <div class="muted">${escapeHtml(p.email)} · ${escapeHtml(p.phone)} · ${escapeHtml(p.location)}${linkedin}</div>
    <p style="margin-top:14px;line-height:1.5">${escapeHtml(p.summary)}</p>
    <h3>Preferred locations</h3><div class="chips">${locs}</div>
    <h3>Skills</h3><div class="chips">${skills}</div>
    <h3>Experience</h3>${exp}
    ${projects ? `<h3>Projects</h3>${projects}` : ""}
    <h3>Accomplishments</h3><div class="chips">${(p.accomplishments||[]).map(a=>`<span class="chip">🏆 ${escapeHtml(a)}</span>`).join("")}</div>`;
}

// ---------- utils ----------
function escapeHtml(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function escapeAttr(s) { return escapeHtml(s).replace(/`/g, "&#96;"); }

// ---------- Filters wiring ----------
function renderPresets() {
  $("#kwPresets").innerHTML = KEYWORD_PRESETS
    .map((k) => `<span class="kw-chip" data-kw="${escapeAttr(k)}">${escapeHtml(k)}</span>`).join("");
  $$("#kwPresets .kw-chip").forEach((chip) => chip.addEventListener("click", () => togglePreset(chip)));
}

function currentKeywords() {
  return $("#keywords").value.split(",").map((k) => k.trim()).filter(Boolean);
}

function togglePreset(chip) {
  const kw = chip.dataset.kw;
  const set = currentKeywords();
  const i = set.findIndex((k) => k.toLowerCase() === kw.toLowerCase());
  if (i >= 0) { set.splice(i, 1); chip.classList.remove("on"); }
  else { set.push(kw); chip.classList.add("on"); }
  $("#keywords").value = set.join(", ");
  findJobs(); // re-search with the new keyword set
}

function syncPresetChips() {
  const set = currentKeywords().map((k) => k.toLowerCase());
  $$("#kwPresets .kw-chip").forEach((c) => c.classList.toggle("on", set.includes(c.dataset.kw.toLowerCase())));
}

function wireFilters() {
  $$(".worktype .seg").forEach((b) => b.addEventListener("click", () => {
    $$(".worktype .seg").forEach((x) => x.classList.toggle("active", x === b));
    FILTERS.worktype = b.dataset.worktype; applyFilters();
  }));
  $("#locationSel").addEventListener("change", (e) => { FILTERS.location = e.target.value; applyFilters(); });
  $("#minChance").addEventListener("input", (e) => {
    FILTERS.minChance = Number(e.target.value);
    $("#chanceVal").textContent = FILTERS.minChance + "%"; applyFilters();
  });
  $("#minSalary").addEventListener("input", (e) => { FILTERS.minSalary = Number(e.target.value) || 0; applyFilters(); });
  $("#keywords").addEventListener("keydown", (e) => { if (e.key === "Enter") findJobs(); });
  $("#keywords").addEventListener("input", syncPresetChips);
  $("#clearFilters").addEventListener("click", () => {
    FILTERS.worktype = "all"; FILTERS.location = "any"; FILTERS.minChance = 0; FILTERS.minSalary = 0;
    $$(".worktype .seg").forEach((x) => x.classList.toggle("active", x.dataset.worktype === "all"));
    $("#locationSel").value = "any";
    $("#minChance").value = 0; $("#chanceVal").textContent = "0%";
    $("#minSalary").value = "";
    applyFilters();
  });
}

// ---------- init ----------
$$(".nav-item").forEach((b) => b.addEventListener("click", () => switchView(b.dataset.view)));
$("#findBtn").addEventListener("click", findJobs);
$("#exportBtn").addEventListener("click", exportCsv);
renderPresets();
wireFilters();

(async function init() {
  const cfg = await api.get("/api/config");
  $("#liveToggle").checked = cfg.use_live;
})();
