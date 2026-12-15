# Phase 1 handover: National Repository (deadline: end of January 2027)

**Goal:** a researcher uploads a PDF, an admin approves it, everyone can find and download it, and it all runs on a real database. Ask stays a preview.

**What exists:** a working front end (`app.html`) with a mock data layer. The live data layer (`assets/repo-api.live.js`) and database (`supabase/schema.sql`) are written but NOT yet tested on a real project. Your job is to make them real.

## Thuso: database and files
1. Create the Supabase project. Run `supabase/schema.sql`. Fix anything that errors.
2. Test the security rules (checklist below). Write down every failure.
3. Set Auth URLs (see `docs/DEPLOY.md`). Make the first admin.
4. Get `scripts/seed_documents.py` working with 5 real PDFs.
5. Check free-tier limits (storage, email sends) and tell Neville if we will hit them.

## AJ: front end
1. Run locally: `python3 -m http.server 8000`, open `/app.html`. Click through every view in mock mode.
2. Once Thuso's project is up, switch `assets/config.js` to live on a branch. Fix every method in `repo-api.live.js` that breaks.
3. Add loading and error states (spinner while listing, clear message on failed upload).
4. Test on a phone. Fix anything that overflows.
5. Test sign-in by email link on the Netlify preview.

## Neville
GitHub and Netlify setup, questions to Janus (below), final testing, admin approvals during the pilot.

## Timeline
- **4 to 8 Jan:** project and schema running, admin made, local live mode working.
- **11 to 22 Jan:** upload, approve, reject, browse, download, suggestions all working live. Seed script loaded with real documents.
- **25 to 29 Jan:** pilot with 5 to 10 users, fix list, final demo to Janus.

## Definition of done
- A researcher signs in by email link, uploads a PDF, and sees it as pending.
- An admin sees it, edits the details, approves it. It appears in the Library.
- A visitor (not signed in) can browse and download approved documents only.
- A visitor cannot see pending or rejected documents or their files.
- Every action appears in the activity log.
- Suggestions and votes work for signed-in users.

## Security test checklist (Thuso, with AJ)
- [ ] Visitor lists documents: sees approved only.
- [ ] Visitor requests a pending file by URL: refused.
- [ ] Contributor inserts a document with status approved: refused.
- [ ] Contributor uploads into another user's folder: refused.
- [ ] Contributor edits or approves any document: refused.
- [ ] Contributor reads the activity log or profiles list: refused.
- [ ] Contributor votes twice on one suggestion: counts once.
- [ ] Admin can approve, reject, unpublish, delete (file removed from storage too).
- [ ] Non-PDF and files over 25 MB are refused.
- [ ] Duplicate PDF (same hash) is flagged.

## Decisions made
- We store the PDFs. merSETA and L&D supplied the dataset, so the starting documents are ours to host.

## Questions for Janus (Neville)
- Who are the first admins?
- Supabase region and POPIA: any restrictions on hosting or personal data?
- Do contributors need approval before they can upload, or is any signed-in user fine?

## Rules
- Branches and pull requests. Nothing straight to `main`.
- No keys, passwords or service keys in the repo, ever. Anon key only, in config.js.
- Keep mock mode working: it is the safe demo.
- Not in Phase 1: Ask answers, text extraction at scale, email notifications, the Workspace.

## Message to send them
Hi Thuso and AJ. Handover time. Repo is on GitHub and the prototype is on Netlify (links in DEPLOY.md). Read docs/PHASE1_HANDOVER.md first: it says exactly who does what and the weekly plan. Short version: Thuso sets up Supabase and tests the security rules, AJ makes the live version work in the front end. Deadline is end of January, we start on 4 Jan. Questions in the group, PRs not pushes to main. I'll be on it next week too.
