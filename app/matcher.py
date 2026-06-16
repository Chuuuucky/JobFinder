"""
Matching / scoring engine.

Given a candidate profile and a job posting, produce:
  - interview_chance: 0-100 best-guess estimate of landing an interview
  - score: raw fit score used for ranking
  - pros: reasons the candidate is a good fit
  - cons: reasons they may not be

The estimate is heuristic and explainable -- it is a guide, not a guarantee.
"""

import re

# Seniority ladder used to compare candidate target vs. job requirement.
SENIORITY_RANK = {
    "intern": 0,
    "entry-level": 1,
    "new grad": 1,
    "junior": 2,
    "associate": 2,
    "mid": 3,
    "senior": 4,
    "staff": 5,
    "principal": 5,
    "lead": 5,
    "manager": 6,
    "director": 7,
}

SENIOR_TITLE_WORDS = ("senior", "sr.", "staff", "principal", "lead", "manager", "director", "head of")
JUNIOR_TITLE_WORDS = ("intern", "junior", "jr.", "entry", "associate", "new grad", "graduate", "i ", " i", "tier 1")


def _norm(text):
    return re.sub(r"[^a-z0-9+/.# ]", " ", (text or "").lower())


def _candidate_max_seniority(profile):
    ranks = [SENIORITY_RANK.get(s, 1) for s in profile.get("seniority", ["entry-level"])]
    return max(ranks) if ranks else 1


def _location_fit(profile, job):
    """Return (fit_bool, reason_str)."""
    if job.get("remote") and profile.get("willing_remote", True):
        return True, "Role is remote (US) — matches your remote preference"
    loc = (job.get("location") or "").lower()
    for pref in profile.get("preferred_locations", []):
        p = pref.lower().replace("remote", "").strip(", ")
        if p and p in loc:
            return True, f"Located in {job.get('location')} — within your preferred area"
    # Iowa towns near Des Moines metro are still a reasonable fit.
    metro = ["des moines", "west des moines", "ankeny", "urbandale", "johnston",
             "ames", "pella", "altoona", "clive", "waukee", "iowa"]
    if any(m in loc for m in metro):
        return True, f"Located in {job.get('location')} — in the Des Moines / central Iowa region"
    return False, f"Located in {job.get('location')} — outside your preferred areas"


def _skill_overlap(profile, job):
    skills = set(s.lower() for s in profile.get("skills", []))
    reqs = [r.lower() for r in job.get("requirements", [])]
    blob = _norm(job.get("description", "")) + " " + _norm(job.get("title", ""))

    matched, missing = [], []
    for r in reqs:
        if r in skills or r in blob:
            matched.append(r)
        else:
            # token-level partial match (e.g. "ci/cd" vs "ci")
            if any(tok and tok in skills for tok in r.split("/")):
                matched.append(r)
            else:
                missing.append(r)
    return matched, missing


def score_job(profile, job):
    """Compute the fit assessment for a single job."""
    pros, cons = [], []
    score = 0.0

    # --- Title / domain relevance -------------------------------------------
    title = _norm(job.get("title", ""))
    domain_hit = next((d for d in profile.get("target_domains", []) if d in title), None)
    title_hit = any(t in title for t in profile.get("target_titles", []))
    if title_hit or domain_hit:
        score += 22
        label = domain_hit or "your target roles"
        pros.append(f"Role aligns with {label} — a core focus area on your resume")
    else:
        # weak title relevance
        score += 6

    # --- Skill overlap -------------------------------------------------------
    matched, missing = _skill_overlap(profile, job)
    n_req = max(1, len(matched) + len(missing))
    coverage = len(matched) / n_req
    score += 34 * coverage
    if matched:
        top = ", ".join(sorted(set(matched))[:6])
        pros.append(f"You match {len(matched)}/{n_req} listed skills, including: {top}")
    if missing:
        miss = ", ".join(sorted(set(missing))[:5])
        cons.append(f"Listed skills not clearly on your resume: {miss}")

    # --- Seniority fit -------------------------------------------------------
    cand = _candidate_max_seniority(profile)
    job_sen = SENIORITY_RANK.get((job.get("seniority") or "").lower(), None)
    raw_title = (job.get("title") or "").lower()
    if job_sen is None:
        if any(w in raw_title for w in SENIOR_TITLE_WORDS):
            job_sen = 4
        elif any(w in raw_title for w in JUNIOR_TITLE_WORDS):
            job_sen = 1
        else:
            job_sen = 3
    gap = job_sen - cand
    if gap <= 0:
        score += 18
        pros.append("Seniority level fits where you are (intern / entry / junior)")
    elif gap == 1:
        score += 9
        cons.append("Slightly above your level — a stretch but reachable")
    else:
        score -= 6 * gap
        cons.append(f"Targets {job.get('seniority','senior')} candidates — likely above your current experience")

    # --- Years of experience -------------------------------------------------
    yrs = job.get("years_required", 0) or 0
    # Christian has ~2 years of cumulative internship/part-time experience.
    cand_years = 2
    if yrs <= cand_years:
        score += 10
        if yrs <= 1:
            pros.append("Experience requirement is entry-friendly (≤1 year)")
    else:
        deficit = yrs - cand_years
        score -= 5 * deficit
        cons.append(f"Asks for ~{yrs} years of experience; you have roughly {cand_years}")

    # --- Location ------------------------------------------------------------
    loc_ok, loc_reason = _location_fit(profile, job)
    if loc_ok:
        score += 14
        pros.append(loc_reason)
    else:
        score -= 10
        cons.append(loc_reason)

    # --- Clearance -----------------------------------------------------------
    if job.get("clearance_required"):
        score -= 25
        cons.append("Requires an active security clearance (TS/SCI) you don't currently hold")

    # --- Normalize to an interview-chance percentage -------------------------
    # Map the raw score (~ -40..100) onto a sensible 5..92 band.
    chance = max(5, min(92, round(score * 0.85 + 8)))

    # A couple of profile-specific positive signals.
    company = (job.get("company") or "").lower()
    if "principal" in company:
        pros.append("You've interned at Principal Financial Group — strong insider familiarity")
        chance = min(95, chance + 5)
    if "sales engineer" in title:
        pros.append("Your 1st-place national sales engineering award is directly relevant")

    if not cons:
        cons.append("No major gaps detected — tailor your resume bullets to the posting to stand out")

    return {
        "score": round(score, 1),
        "interview_chance": chance,
        "pros": pros[:5],
        "cons": cons[:5],
        "matched_skills": sorted(set(matched)),
        "missing_skills": sorted(set(missing)),
    }


def rank_jobs(profile, jobs, top_n=20):
    """Score and return the top N jobs by fit."""
    scored = []
    for job in jobs:
        assessment = score_job(profile, job)
        merged = dict(job)
        merged.update(assessment)
        scored.append(merged)
    scored.sort(key=lambda j: (j["interview_chance"], j["score"]), reverse=True)
    return scored[:top_n]
