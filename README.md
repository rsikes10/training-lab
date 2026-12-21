# TrainingLab

A private lifting + running dashboard.

- **Runs and watch sessions** come from your Garmin watch through the Garmin Connect Personal API, pulled daily by a GitHub Action.
- **Lifting sets** are logged from your phone on `log.html` (weight, reps, RPE).
- **Everything is stored in Supabase** with row-level security, so only you, signed in, can see or change any of it.
- **The dashboard** (`index.html`) computes every metric in the browser: estimated 1RMs, PR board, hard sets per muscle, intensity mix, fitness/fatigue/form, load ramp, Session Score+, weekly mileage, HR zones, aerobic efficiency and race predictions.

Preview it with sample data, no setup needed: open `index.html?demo=1`.

No part of this project calls the CBBD API.

## Setup (about 20 minutes, once)

### 1. Supabase (database + sign-in)
1. Create a free account at [supabase.com](https://supabase.com) and a new project (any name, pick a region near Chicago, e.g. `us-east-2`).
2. **SQL Editor → New query**: paste all of `supabase/schema.sql` and click **Run**.
3. **Authentication → Users → Add user → Create new user**: enter your email. This is the only account that can sign in.
4. **Authentication → Sign In / Providers**: turn **off** "Allow new users to sign up", so nobody else can create an account.
5. **Authentication → URL Configuration**: set **Site URL** to your site address (step 3 below), e.g. `https://rsikes10.github.io/training-lab/`, and add `https://rsikes10.github.io/training-lab/**` under **Redirect URLs** (the `**` covers both pages).
6. **Project Settings → API**: copy the **Project URL** and the **anon public** key into `site/js/config.js`. The anon key is safe in the website; the service_role key is not.
7. Copy your user's **UID** from Authentication → Users. You'll need it in step 2.

### 2. GitHub secrets (for the daily Garmin pull)
Repo → **Settings → Secrets and variables → Actions → New repository secret**, four times:

| Name | Value |
|---|---|
| `GARMIN_API_KEY` | Garmin Connect (web) → Settings → Personal API Key → Create Key |
| `SUPABASE_URL` | Project URL from Supabase |
| `SUPABASE_SERVICE_KEY` | Supabase → Project Settings → API Keys → the **secret** key (`sb_secret_...`) or legacy **service_role** key |
| `OWNER_ID` | Your user UID from Supabase |

Then **Actions → Garmin pull → Run workflow**, with `days` = `365` for a first backfill. After that it runs daily on its own (around 3 AM Chicago time).

### 3. Hosting
GitHub Pages: repo → **Settings → Pages → Source: GitHub Actions**. The "Publish site" workflow deploys `site/` on every push to `main`.
Free GitHub Pages needs a public repo. That's fine here: the code is public but every data row lives in Supabase behind your sign-in.
If you want the repo private too, use Cloudflare Pages (free, works with private repos): build command none, output directory `site`.

### 4. Personal settings
In `site/js/config.js`, set `maxHR` (Garmin estimates it under Heart Rate Zones), `easyHRCeiling` (average HR at or below which a run counts as easy) and `bodyweightLb`.

## How the numbers work
- **e1RM**: Epley, weight × (1 + reps/30), rounded to 2.5 lb.
- **Load**: effort × minutes. Lifts use the average RPE of the session's sets × session length (from the Garmin Strength activity on the same day, or about 3 minutes per set). Runs and other activities use an effort level estimated from average HR as a % of max HR.
- **Fitness / fatigue / form**: 42-day and 7-day exponentially weighted averages of daily load; form = fitness − fatigue. These need about 6 weeks of history before they mean much.
- **Load ramp**: average daily load over the last 7 days ÷ the last 28 days.
- **Session Score+**: a session's load ÷ your average session load over 90 days × 100.
- **Hard sets**: sets at RPE 7 or higher (unrated sets count), credited to muscles via the map in `site/js/metrics.js` (compound lifts give half credit to secondary muscles). Add your own exercises to `MUSCLES` there.
- **Aerobic efficiency**: meters per heartbeat, (speed m/min) ÷ average HR, on easy runs only.
- **Race predictions**: Riegel's formula, T2 = T1 × (D2/D1)^1.06, from your best 3K+ run in the last 60 days.

## Development
- `node tests/metrics.test.js` runs the metric tests.
- `python scripts/garmin_pull.py --days 14` runs the pull locally (set the four environment variables first).
- Blog: the `posts` table is ready; the blog pages are the next phase.
