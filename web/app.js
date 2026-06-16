// JobFinder dashboard front-end
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

let LAST_JOBS = [];

const api = {
  async get(p) { const r = await fetch(p); return r.json(); },
  async post(p, body) {
    const r = await fetch(p, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {}),
    });
    return r.json();
  },
};

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.remove("hidden");
  clearTimeout(t._t);
  t._t = setTimeout(() => t.classList.add("hidden"), 2600);
}

function chanceColor(p) {
  if (p >= 70) return "var(--good)";
  if (p >= 45) return "var(--warn)";
  return "var(--bad)";
}

// ---------- Views ----------
function switchView(name) {
  $$(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.view === name));
  $$(".view").forEach((v) => v.classList.add("hidden"));
  $(`#view-${name}`).classList.remove("hidden");
  const titles = {
    matches: ["Job Matches", "Top roles in Des Moines & remote, ranked by interview chance."],
    profile: ["Profile", "The information used to find and rank jobs for you."],
  };
  $("#viewTitle").textContent = titles[name][0];
  $("#viewSub").textContent = titles[name][1];
  if (name === "profile") loadProfile();
}

// ---------- Matches ----------
function jobCard(job) {
  const locTag = job.remote
    ? `<span class="tag remote">🌐 Remote</span>`
    : `<span class="tag local">📍 ${escapeHtml(job.location)}</span>`;
  const pros = (job.pros || []).map((p) => `<li>${escapeHtml(p)}</li>`).join("");
  const cons = (job.cons || []).map((c) => `<li>${escapeHtml(c)}</li>`).join("");

  return `
  <div class="card" id="card-${job.id}">
    <div class="card-top">
      <div>
        <div class="job-title">${escapeHtml(job.title)}</div>
        <div class="job-meta">
          <span>🏢 ${escapeHtml(job.company)}</span>
          ${locTag}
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

function renderJobs(jobs) {
  LAST_JOBS = jobs;
  const wrap = $("#cards");
  $("#emptyMatches").classList.toggle("hidden", jobs.length > 0);
  wrap.innerHTML = jobs.map(jobCard).join("");

  const remote = jobs.filter((j) => j.remote).length;
  const chances = jobs.map((j) => j.interview_chance || 0);
  const avg = chances.length ? Math.round(chances.reduce((a, b) => a + b, 0) / chances.length) : 0;
  $("#stMatches").textContent = jobs.length;
  $("#stRemote").textContent = remote;
  $("#stLocal").textContent = jobs.length - remote;
  $("#stAvg").textContent = avg + "%";
  $("#exportBtn").disabled = jobs.length === 0;
}

async function findJobs() {
  const btn = $("#findBtn");
  btn.disabled = true;
  $("#findLabel").innerHTML = `<span class="spin"></span> Searching…`;
  try {
    const useLive = $("#liveToggle").checked;
    const data = await api.post("/api/search", { use_live: useLive });
    renderJobs(data.jobs || []);
    const m = data.meta || {};
    $("#srcStatus").textContent = "Source: " + ((m.sources_used || []).join(", ") || "—");
    toast(`Found ${data.jobs.length} matches`);
  } catch (e) {
    toast("Search failed: " + e.message);
  } finally {
    btn.disabled = false;
    $("#findLabel").textContent = "⚡ Find 20 best jobs";
  }
}

// ---------- Export ----------
function exportCsv() {
  if (!LAST_JOBS.length) return;
  const cols = ["interview_chance", "title", "company", "location", "remote", "seniority", "salary", "url"];
  const head = ["interview_chance", "position", "company", "location", "remote", "seniority", "salary", "posting_url"];
  const esc = (v) => `"${String(v == null ? "" : v).replace(/"/g, '""')}"`;
  const rows = LAST_JOBS.map((j) => cols.map((c) => esc(c === "interview_chance" ? j[c] + "%" : j[c])).join(","));
  const csv = [head.join(","), ...rows].join("\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "job_matches.csv";
  a.click();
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

// ---------- init ----------
$$(".nav-item").forEach((b) => b.addEventListener("click", () => switchView(b.dataset.view)));
$("#findBtn").addEventListener("click", findJobs);
$("#exportBtn").addEventListener("click", exportCsv);

(async function init() {
  const cfg = await api.get("/api/config");
  $("#liveToggle").checked = cfg.use_live;
})();
