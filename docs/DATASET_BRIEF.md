# National Repository dataset: brief for the R&D interns

**Goal:** get the merSETA and L&D PDFs organised so we can load them in the first week of January. You only organise folders and PDFs. The details (title, year, keywords) are drafted by a script, then checked by a person.

## Folder layout
```
data/
  merSETA/
    Sector Skills Plans/
    Annual Reports and Plans/
    Research Reports/
    Labour-Market Data/
    Wits REAL/
    Policy and Legislation/
  L&D/
    (same six folders)
```
- Top folder = who gave us the document. Second folder = the collection. Use these six names exactly.
- If a document fits none, put it in a folder called `_UNSORTED` and tell Neville.
- Deeper subfolders are fine, but the first two levels must be as above.

## PDF rules
- PDF only, under 25 MB each.
- File name: `year_organisation_short-title.pdf`, e.g. `2025_merSETA_sector-skills-plan.pdf`. No spaces or special characters.
- No duplicates. Remove copies of the same document.
- Prefer the text version over a scan. Flag scanned documents.
- Anything with personal information goes in a `_HOLD` folder until we confirm.

## Checks before handing over
- [ ] Every file opens and is the right document.
- [ ] Every file is in a source folder and a collection folder.
- [ ] No duplicates.
- [ ] `_UNSORTED` and `_HOLD` listed for Neville.

## What happens next (Neville and Thuso)
1. Run `scripts/make_metadata_csv.py data/ draft.csv`. It drafts title, year, period, organisation, collection, type and keywords.
2. A person fixes the draft in Excel (titles, authors, abstract, keywords).
3. Run `scripts/seed_documents.py` to load everything.
