# JobFinder 🎯

A personal job-search dashboard for **Christian Alicea**. It pulls openings in
the **Des Moines area and remote**, ranks the **20 best matches** against your
resume, and for each one shows **why you fit**, **where you might fall short**,
and a best-guess **interview chance**. Export the matches to CSV and apply
yourself — JobFinder finds and ranks, it doesn't auto-apply.

> No third-party packages required. Python 3.8+ only. Runs entirely on your
> machine.

---

## Quick start

```bash
python3 run.py
```

Your browser opens `http://127.0.0.1:8000`. Click **⚡ Find 20 best jobs**.

Options:

```bash
python3 run.py --port 8080     # custom port
python3 run.py --offline       # use bundled sample jobs only (no internet)
python3 run.py --no-browser    # don't auto-open the browser
```

---

## How it works

| Piece | What it does |
|------|--------------|
| **Sources** (`app/sources.py`) | Pulls live jobs from **Remotive** (remote, no key) and **Adzuna** (Des Moines/local, free key). Falls back to a bundled realistic sample dataset if offline. |
| **Matcher** (`app/matcher.py`) | Scores each job vs. your resume — title/domain relevance, skill overlap, seniority fit (intern/entry/junior), years required, location, clearance. Produces an interview-chance % + pros/cons. |
| **Dashboard** (`web/`) | Cards with the interview-chance ring, pros/cons, a link to the posting, and a one-click **Export CSV** of all matches. Plus a Profile view of the resume data used for matching. |

The dashboard does **not** store credentials, generate passwords, or submit
applications. It surfaces the best-fit roles and links you straight to each
posting so you can apply on your own.

---

## Getting live local (Des Moines) results

Remote results work out of the box via Remotive. For **Des Moines / Iowa**
postings, add free Adzuna keys (60-second signup at
<https://developer.adzuna.com/>):

```bash
cp config.example.json config.json
# edit config.json -> set adzuna_app_id and adzuna_app_key
```

…or export them as environment variables:

```bash
export ADZUNA_APP_ID=xxxx
export ADZUNA_APP_KEY=xxxx
python3 run.py
```

`config.json` is git-ignored so keys never get committed.

---

## Project layout

```
JobFinder/
├── run.py                 # launcher
├── config.example.json    # copy to config.json to add API keys
├── app/
│   ├── server.py          # stdlib HTTP server + JSON API
│   ├── sources.py         # live job connectors + sample fallback
│   └── matcher.py         # scoring / pros-cons engine
├── data/
│   ├── profile.json       # your resume, structured
│   └── sample_jobs.json   # offline demo dataset
└── web/                   # dashboard (index.html / style.css / app.js)
```
