#!/usr/bin/env python3
"""Turn the finished 'Collection log' sheet (merSIA_Search_Strings.xlsm) into the seed CSV.

Usage:
  pip install openpyxl
  python scripts/collection_log_to_csv.py merSIA_Search_Strings.xlsm metadata.csv data/

Third argument is the folder that holds the saved PDFs. "Saved file / folder" in the log is read as a path
relative to that folder (or just a file name, which is searched for inside it).
Only rows whose Decision starts with include / included / yes / accept are kept.
Rows with a problem go to metadata.csv with a note, and are listed at the end. Fix the log, run again.
"""
import csv, os, re, sys
import openpyxl

KEEP = ("include", "yes", "accept")
COLLECTION_RULES = [  # first match wins, checked against the Document type text
    (r"sector skills plan|\bssp\b|sector brief|sector profile", "Sector Skills Plans"),
    (r"annual report|annual performance|strategic plan|\bapp\b", "Annual Reports and Plans"),
    (r"dataset|statistic|data table|labour market|labor market|lmi", "Labour-Market Data"),
    (r"policy|legislation|gazette|regulation|act\b|guideline|directive|notice", "Policy and Legislation"),
    (r"\breal\b", "Wits REAL"),
    (r"research|report|study|tracer|working paper|article|thesis|journal|evaluation", "Research Reports"),
]
TYPE_RULES = [(r"sector skills plan|\bssp\b", "Plan"), (r"annual performance|strategic plan|\bapp\b", "Plan"), (r"annual report", "Report"),
              (r"dataset|statistic|data", "Dataset"), (r"policy|legislation|gazette|regulation|act\b|directive|notice", "Policy"),
              (r"brief|profile", "Brief"), (r"article|journal|thesis", "Article")]

def pick(rules, text, default):
    t = (text or "").lower()
    for pat, val in rules:
        if re.search(pat, t): return val
    return default

def tags(*cells):
    out, seen = [], set()
    for c in cells:
        for t in re.split(r"[;,|/]", str(c or "")):
            t = t.strip().lower()
            if t and t not in seen and t not in ("all", "none", "n/a"): seen.add(t); out.append(t)
    return out

def find_file(root, ref):
    ref = (ref or "").strip().strip('"')
    if not ref: return ""
    p = os.path.join(root, ref)
    if os.path.isfile(p): return ref.replace("\\", "/")
    base = os.path.basename(ref)
    for d, _, fs in os.walk(root):
        if base in fs: return os.path.relpath(os.path.join(d, base), root).replace("\\", "/")
    return ""

def main(xlsm, out_csv, root):
    ws = openpyxl.load_workbook(xlsm, data_only=True)["Collection log"]
    rows = list(ws.iter_rows(values_only=True))
    hi = next(i for i, r in enumerate(rows) if r and r[0] == "Record ID")
    head = [str(h).strip() for h in rows[hi]]; ix = {h: i for i, h in enumerate(head)}
    g = lambda r, k: ("" if r[ix[k]] is None else str(r[ix[k]]).strip())
    out, problems, kept = [], [], 0
    for r in rows[hi + 1:]:
        if not r or not g(r, "Record ID"): continue
        if not g(r, "Decision").lower().startswith(KEEP): continue
        kept += 1; notes = []
        title = re.sub(r"\s+", " ", g(r, "Document title"))
        year = re.search(r"(19|20)\d\d", g(r, "Publication year")); year = year.group(0) if year else ""
        dtype = g(r, "Document type"); f = find_file(root, g(r, "Saved file / folder"))
        if not title: notes.append("NO TITLE")
        if not year: notes.append("NO YEAR")
        if not f: notes.append("FILE NOT FOUND: " + g(r, "Saved file / folder"))
        if g(r, "Duplicate of"): notes.append("MARKED DUPLICATE OF " + g(r, "Duplicate of"))
        link = g(r, "URL / DOI"); doi = re.search(r"10\.\d{4,9}/\S+", link)
        pub = g(r, "Author / publisher")
        out.append([f, title, "", year, g(r, "Financial year"), pub, pick(TYPE_RULES, dtype, "Report"), pick(COLLECTION_RULES, dtype, "Research Reports"),
                    doi.group(0).rstrip(".,;)") if doi else "", "" if doi else link, g(r, "Reason / relevance"),
                    ";".join(tags(g(r, "Chamber tags"), g(r, "Sub-sector tags"), g(r, "Programme tags"))), "; ".join(notes), g(r, "Record ID")])
        if notes: problems.append((g(r, "Record ID"), notes))
    with open(out_csv, "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh); w.writerow(["file", "title", "authors", "year", "period", "org", "type", "collection", "doi", "url", "abstract", "keywords", "note", "record_id"])
        w.writerows(out)
    print(f"{kept} included rows written to {out_csv}. {len(problems)} need attention:")
    for rid, n in problems[:40]: print(" ", rid, "|", "; ".join(n))

if __name__ == "__main__":
    if len(sys.argv) != 4: sys.exit(__doc__)
    main(*sys.argv[1:])
