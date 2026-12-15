#!/usr/bin/env python3
"""Draft the metadata CSV from a folder of PDFs. No internet, no AI, runs on your machine.

Folder layout:   <root>/<organisation>/<collection>/<any subfolders>/file.pdf
                 e.g. data/merSETA/Sector Skills Plans/2025_merSETA_sector-skills-plan.pdf

Usage:
  pip install pypdf
  python scripts/make_metadata_csv.py data/ metadata_draft.csv

What it fills: file, title, year, period, org (from folder), collection (from folder),
type (guessed from collection), keywords (most distinctive words), pages note.
What a person must check: title, authors, abstract, keywords, and any row marked CHECK in the note column.
Then pass the cleaned CSV and the folder to seed_documents.py.
The "file" column is the path relative to <root>, so seed_documents.py must be given the same <root>.
"""
import csv, math, os, re, sys
from collections import Counter
from pypdf import PdfReader

STOP = set("""a about above after again all also am an and any are as at be because been before being between both but by can could did do does doing down during each few for from further had has have having he her here hers him his how i if in into is it its just may me more most my no nor not now of off on once only or other our out over own per same she should so some such than that the their them then there these they this those through to too under until up us very was we were what when where which while who whom why will with within would you your""".split())
TYPE_BY_COLLECTION = {"sector skills plans": "Plan", "annual reports and plans": "Report", "research reports": "Report",
                      "labour-market data": "Dataset", "wits real": "Brief", "policy and legislation": "Policy"}

def words(text):
    return [w for w in re.findall(r"[a-z][a-z\-]{3,}", text.lower()) if w not in STOP]

def read(path, pages=12):
    r = PdfReader(path); out = []
    for p in r.pages[:pages]:
        try: out.append(p.extract_text() or "")
        except Exception: out.append("")
    return r, out

def guess_title(r, texts, fname):
    t = (r.metadata.title or "").strip() if r.metadata else ""
    if len(t) > 8 and not re.search(r"\.(docx?|pdf|indd)$|^untitled|microsoft", t, re.I): return t
    lines = [l.strip() for l in (texts[0] if texts else "").splitlines() if 8 <= len(l.strip()) <= 160]
    if lines: return lines[0]
    return re.sub(r"[_\-]+", " ", os.path.splitext(fname)[0]).strip()

def guess_year(fname, texts):
    m = re.match(r"((?:19|20)\d\d)[_\- ]", fname) or re.search(r"\b((?:19|20)\d\d)\b", fname)
    if m: return m.group(1)
    yrs = re.findall(r"\b(20[0-3]\d)\b", " ".join(texts[:2]))
    return Counter(yrs).most_common(1)[0][0] if yrs else ""

def guess_period(fname, texts):
    s = fname + " " + " ".join(texts[:2])
    m = re.search(r"\b((?:19|20)\d\d)\s*/\s*(\d\d)\b", s)
    if m: return f"{m.group(1)}/{m.group(2)}"
    m = re.search(r"\b((?:19|20)\d\d)\s*(?:-|to|–)\s*((?:19|20)\d\d)\b", s)
    return f"{m.group(1)}-{m.group(2)}" if m else ""

def main(root, out_csv):
    files = []
    for d, _, fs in os.walk(root):
        for f in fs:
            if f.lower().endswith(".pdf"): files.append(os.path.join(d, f))
    files.sort(); docs = []
    for p in files:
        rel = os.path.relpath(p, root); parts = rel.split(os.sep)
        org = parts[0] if len(parts) > 1 else ""; col = parts[1] if len(parts) > 2 else ""
        try: r, texts = read(p); err = ""
        except Exception as e: r, texts, err = None, [], "CANNOT READ PDF"
        docs.append((rel, org, col, r, texts, err))
    df = Counter()
    for d in docs: df.update(set(words(" ".join(d[4]))))
    n = max(len(docs), 1)
    with open(out_csv, "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh); w.writerow(["file", "title", "authors", "year", "period", "org", "type", "collection", "doi", "url", "abstract", "keywords", "note"])
        for rel, org, col, r, texts, err in docs:
            fname = os.path.basename(rel); notes = [err] if err else []
            if r is not None and not "".join(texts).strip(): notes.append("NO TEXT (scanned?)")
            if not col: notes.append("CHECK collection (not in a collection folder)")
            tf = Counter(words(" ".join(texts)))
            ranked = sorted(tf, key=lambda t: tf[t] * math.log((n + 1) / (df[t] + 0.5)), reverse=True)
            kws = [t for t in ranked if tf[t] >= 3][:6]
            title = guess_title(r, texts, fname) if r is not None else fname
            doi = (re.search(r"10\.\d{4,9}/[^\s\"<>]+", " ".join(texts[:2])) or [None])[0] or ""
            w.writerow([rel, title, "", guess_year(fname, texts), guess_period(fname, texts), org, TYPE_BY_COLLECTION.get(col.lower(), "Report"), col, doi.rstrip(".,;)"), "", "", ";".join(kws), "; ".join(notes)])
    print(f"Wrote {len(docs)} rows to {out_csv}. Check title, authors, abstract and keywords, and every row with a note.")

if __name__ == "__main__":
    if len(sys.argv) != 3: sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
