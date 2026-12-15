# Deploy: GitHub, Netlify, Supabase

Rule: no secrets in the repo. `assets/config.js` holds only the public (anon) key. The service key lives on your machine only.

## 1. GitHub (Neville)
```
cd merSIA-prototype
git init
git add .
git commit -m "merSIA prototype: Ask, Library, Admin (mock mode)"
git branch -M main
git remote add origin https://github.com/<org-or-user>/mersia-prototype.git
git push -u origin main
```
Create the empty repo on GitHub first (private). Add Thuso and AJ as collaborators. Work in branches, merge by pull request.

## 2. Netlify (Neville)
1. Netlify > Add new site > Import from Git > pick the repo.
2. Build command: empty. Publish directory: `.` (netlify.toml already says this).
3. Every push to `main` deploys. Every pull request gets a preview link. Interns test on previews.
4. Note the site URL, e.g. `https://mersia-prototype.netlify.app`.

The site runs in mock mode until config.js says `live`. Mock mode is safe to share.

## 3. Supabase (Thuso)
1. New project (pick a region close to South Africa; check POPIA with Janus before storing personal data).
2. SQL editor: paste `supabase/schema.sql`, run. Check Table editor shows 6 tables and Storage shows a private `documents` bucket.
3. Authentication > URL configuration: Site URL = your Netlify URL. Redirect URLs: add the Netlify URL, the Netlify preview wildcard, and `http://localhost:8000`.
4. Authentication > Providers > Email: on. (Magic link. Check the built-in email limit; use custom SMTP if invites get throttled.)
5. Sign in once on the site, then in the SQL editor run the make-admin statement at the bottom of schema.sql.
6. Settings > API: copy Project URL and the `anon` public key. Never copy the `service_role` key into the repo.

## 4. Go live
Edit `assets/config.js`:
```
window.MERSIA_CONFIG = { mode: "live", apiBase: "https://xxxx.supabase.co", publicKey: "<anon key>" };
```
Commit on a branch, open a PR, test on the preview, merge.

## 5. Load the first documents
See `scripts/seed_documents.py` (needs the service key in an environment variable, run locally only).
