"""
Job source connectors.

Each connector returns a list of jobs normalized to this schema:
    id, title, company, location, remote, url, portal, source,
    posted, salary, years_required, seniority, clearance_required,
    description, requirements[]

Live sources are used when the app runs on a machine with internet access.
If a source fails (no network, no API key, rate limit), it is skipped and the
bundled sample dataset is used so the dashboard always has data to show.
"""

import json
import os
import re
import ssl
import urllib.parse
import urllib.request

DATA_DIR = os.path.join(os.path.dirname(__file__), "..", "data")
UA = "Mozilla/5.0 (compatible; JobApplierBot/1.0; +local)"

# Keyword sets used to guess requirements/seniority/clearance from free text.
SKILL_VOCAB = [
    "python", "java", "c++", "c#", "sql", "snowflake", "power bi", "aws", "azure",
    "gcp", "servicenow", "jamf", "mecm", "active directory", "snipe-it", "grc",
    "secure coding", "scripting", "automation", "logging", "compliance", "ci/cd",
    "pipelines", "troubleshooting", "networking", "security", "data center",
    "hardware", "incident response", "risk", "soc", "firewall", "linux",
    "terraform", "docker", "kubernetes", "splunk", "siem", "vulnerability",
]


def _http_get(url, timeout=12):
    ctx = ssl.create_default_context()
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
        return resp.read()


def _infer_requirements(text):
    t = (text or "").lower()
    return [s for s in SKILL_VOCAB if s in t][:10]


def _infer_seniority(title, text):
    blob = f"{title} {text}".lower()
    if any(w in blob for w in ("senior", "sr.", "staff", "principal", "lead", "manager", "director")):
        return "senior"
    if any(w in blob for w in ("intern",)):
        return "intern"
    if any(w in blob for w in ("junior", "jr.", "entry", "associate", "new grad", "graduate")):
        return "entry-level"
    return "mid"


def _infer_years(text):
    m = re.search(r"(\d+)\s*\+?\s*(?:years|yrs)", (text or "").lower())
    return int(m.group(1)) if m else 1


def load_sample_jobs():
    path = os.path.join(DATA_DIR, "sample_jobs.json")
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


# --------------------------------------------------------------------------- #
# Live connectors                                                             #
# --------------------------------------------------------------------------- #
def fetch_remotive(keywords):
    """Remotive: free remote-jobs API, no key required."""
    out = []
    for kw in keywords:
        url = "https://remotive.com/api/remote-jobs?" + urllib.parse.urlencode({"search": kw, "limit": 20})
        try:
            data = json.loads(_http_get(url))
        except Exception:
            continue
        for j in data.get("jobs", []):
            desc = re.sub(r"<[^>]+>", " ", j.get("description", ""))
            out.append({
                "id": f"rmtv-{j.get('id')}",
                "title": j.get("title", ""),
                "company": j.get("company_name", ""),
                "location": j.get("candidate_required_location", "Remote"),
                "remote": True,
                "url": j.get("url", ""),
                "portal": "Remotive",
                "source": "remotive",
                "posted": (j.get("publication_date", "") or "")[:10],
                "salary": j.get("salary", "") or "Not listed",
                "years_required": _infer_years(desc),
                "seniority": _infer_seniority(j.get("title", ""), desc),
                "clearance_required": "clearance" in desc.lower(),
                "description": desc[:600],
                "requirements": _infer_requirements(desc + " " + j.get("title", "")),
            })
    return out


def fetch_adzuna(keywords, config):
    """Adzuna: great for Des Moines / local roles. Requires free app_id + app_key."""
    app_id = config.get("adzuna_app_id")
    app_key = config.get("adzuna_app_key")
    if not app_id or not app_key:
        return []
    out = []
    for kw in keywords:
        params = urllib.parse.urlencode({
            "app_id": app_id, "app_key": app_key,
            "what": kw, "where": "Des Moines, Iowa",
            "results_per_page": 15, "max_days_old": 30,
        })
        url = f"https://api.adzuna.com/v1/api/jobs/us/search/1?{params}"
        try:
            data = json.loads(_http_get(url))
        except Exception:
            continue
        for j in data.get("results", []):
            desc = j.get("description", "")
            loc = (j.get("location") or {}).get("display_name", "Iowa")
            sal = ""
            if j.get("salary_min"):
                sal = f"${int(j['salary_min']):,} - ${int(j.get('salary_max', j['salary_min'])):,}"
            out.append({
                "id": f"adz-{j.get('id')}",
                "title": j.get("title", ""),
                "company": (j.get("company") or {}).get("display_name", ""),
                "location": loc,
                "remote": "remote" in (loc + " " + desc).lower(),
                "url": j.get("redirect_url", ""),
                "portal": "Adzuna",
                "source": "adzuna",
                "posted": (j.get("created", "") or "")[:10],
                "salary": sal or "Not listed",
                "years_required": _infer_years(desc),
                "seniority": _infer_seniority(j.get("title", ""), desc),
                "clearance_required": "clearance" in desc.lower(),
                "description": desc[:600],
                "requirements": _infer_requirements(desc + " " + j.get("title", "")),
            })
    return out


def _dedupe(jobs):
    seen, out = set(), []
    for j in jobs:
        key = (j.get("title", "").lower().strip(), j.get("company", "").lower().strip())
        if key in seen:
            continue
        seen.add(key)
        out.append(j)
    return out


def gather_jobs(profile, config):
    """
    Aggregate jobs from all enabled live sources, falling back to the bundled
    sample dataset. Returns (jobs, meta) where meta describes what happened.
    """
    keywords = config.get("keywords") or [
        "information security", "security engineer", "soc analyst",
        "network engineer", "data analyst", "cloud engineer", "it support",
    ]
    jobs, used = [], []

    if config.get("use_live", True):
        remotive = fetch_remotive(keywords[:4])
        if remotive:
            jobs += remotive
            used.append(f"Remotive ({len(remotive)})")
        adzuna = fetch_adzuna(keywords[:4], config)
        if adzuna:
            jobs += adzuna
            used.append(f"Adzuna ({len(adzuna)})")

    if not jobs:
        jobs = load_sample_jobs()
        used.append(f"Bundled sample dataset ({len(jobs)})")

    jobs = _dedupe(jobs)
    meta = {
        "sources_used": used,
        "live": bool(config.get("use_live", True)) and not any("sample" in u for u in used),
        "total_fetched": len(jobs),
    }
    return jobs, meta
