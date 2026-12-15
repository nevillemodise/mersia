#!/usr/bin/env python3
"""Bulk-load PDFs into the merSIA repository (approved, ready to browse).

Usage:
  pip install supabase
  export SUPABASE_URL=https://xxxx.supabase.co
  export SUPABASE_SERVICE_KEY=...        # service_role key. NEVER commit it, NEVER put it in the front end.
  python scripts/seed_documents.py metadata.csv data/   (file column = path relative to data/)

CSV columns: file,title,authors,year,period,org,type,collection,doi,url,abstract,keywords
  authors and keywords are separated by semicolons. collection is the collection NAME (must exist).
"""
import csv, hashlib, os, sys, uuid
from supabase import create_client

def main(csv_path, pdf_dir):
    url, key = os.environ["SUPABASE_URL"], os.environ["SUPABASE_SERVICE_KEY"]
    sb = create_client(url, key)
    cols = {c["name"]: c["id"] for c in sb.table("collections").select("id,name").execute().data}
    admin = sb.table("profiles").select("id,name").eq("role", "admin").limit(1).execute().data
    owner = admin[0]["id"] if admin else None
    if not owner:
        sys.exit("No admin profile yet. Sign in once on the site, then run the make-admin SQL in schema.sql.")
    for row in csv.DictReader(open(csv_path, encoding="utf-8")):
        if not row.get("file") or row.get("note", "").strip():
            print("skip (fix first):", row.get("title") or row.get("file"), "|", row.get("note", "")); continue
        path = os.path.join(pdf_dir, row["file"])  # "file" is the path relative to the root folder
        data = open(path, "rb").read()
        digest = hashlib.sha256(data).hexdigest()
        if sb.table("documents").select("id").eq("sha256", digest).execute().data:
            print("skip (already there):", row["file"]); continue
        if row.get("collection") and row["collection"] not in cols:
            print("WARNING unknown collection:", row["collection"])
        doc_id = str(uuid.uuid4()); storage_path = f"{owner}/{doc_id}.pdf"
        sb.storage.from_("documents").upload(storage_path, data, {"content-type": "application/pdf"})
        pages = 0
        try:
            from pypdf import PdfReader; pages = len(PdfReader(path).pages)
        except Exception:
            pass
        sb.table("documents").insert({
            "id": doc_id, "status": "approved", "title": row["title"], "authors": [a.strip() for a in row.get("authors", "").split(";") if a.strip()],
            "year": row.get("year", ""), "period": row.get("period", ""), "org": row.get("org", ""), "type": row.get("type", "Report"), "collection_id": cols.get(row.get("collection", "")),
            "doi": row.get("doi", ""), "url": row.get("url", ""), "abstract": row.get("abstract", ""),
            "keywords": [k.strip() for k in row.get("keywords", "").split(";") if k.strip()],
            "file_path": storage_path, "file_name": os.path.basename(path), "size_bytes": len(data), "pages": pages, "sha256": digest,
            "submitted_by": owner, "submitter_name": "merSIA team", "rights_confirmed": True, "approved_at": "now()", "approved_by": owner,
        }).execute()
        print("added:", row["title"])

if __name__ == "__main__":
    if len(sys.argv) != 3: sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
