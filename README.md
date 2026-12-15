# merSIA prototype

Front-end prototype of merSIA, the merSETA Sector Intelligence Assistant, including the new **National Repository**.

Live landing page and workspace were built earlier. This update adds the repository.

## What is in this repo
| File or folder | What it is |
| --- | --- |
| `index.html` | Landing page |
| `demo.html` | Workspace (notes, reader, study tools, shared library) |
| `search.html` | Assistant page |
| `ingest.js`, `vendor/` | In-browser PDF reading (pdf.js) |
| `app.html` | **merSIA app: Ask, Library, Contribute, Suggest, Notes, Admin** (new) |
| `assets/repository.js`, `assets/repository.css` | App UI |
| `assets/config.js` | Front-end settings. `mode: "mock"` now. Set the API URL and public key here when the backend exists |
| `assets/indexer.js` | Text extraction, chunking and term matching (mock of the backend indexing job) |
| `assets/repo-api.js` | Data layer, including search over approved documents. **Mock.** Swap for real API calls when the backend exists |
| `assets/samples/` | Placeholder PDFs used to seed the demo |
| `docs/BACKEND_SPEC.md` | Data model, endpoints and rules for the backend |

## The merSIA app (`app.html`)
One app, not two systems. The National Repository is the library the assistant reads.

- **Ask.** Ask a question and get an answer built only from approved PDFs, with the document and page behind every claim. Choose the scope: all approved documents, one collection, or one document. If nothing in the library supports an answer, it says so.
- **Library.** The National Repository: browse and search approved PDFs by collection, type and year. Preview, download, copy citation, or "Ask about this document".
- **Contribute.** Researchers and learners upload a PDF with details. It goes to the review queue and they can track the decision.
- **Suggest a paper.** Anyone can request a paper and vote on others. Admins triage and link the finished upload.
- **Notes.** Save cited answers with your own note and copy them with their sources.
- **Admin** (role inside the same app). Review queue (preview, approve, edit and approve, reject with reason), published list with index status, direct bulk upload, collections, suggestions, activity log.
- **Approval is the gate.** Approving a PDF indexes it by page so merSIA can search it. Unpublishing, rejecting or deleting removes it from the index. Nothing unapproved is ever searchable.
- The answer in this prototype is extractive: it is assembled from the retrieved passages, not written by a language model. The LLM step comes with the backend.

## Run it
It is a static site, but pdf.js needs a web server (it will not work from `file://`).

```bash
python3 -m http.server 8000
# open http://localhost:8000/app.html
```

Sign in (demo only): contributors use any name and a valid-looking email. Admins use any name and the code `demo`. Data is stored in your browser (IndexedDB). Use "Reset demo data" at the top of the page to start over.

## Deploy
Any static host works (GitHub Pages, Netlify). Point it at the repo root.

## Status
- Front end: built.
- Backend: not built. See `docs/BACKEND_SPEC.md`. The only file that changes on the front end is `assets/repo-api.js`.
- The older shared library inside `demo.html` stores extracted text only. The PDF library in `app.html` replaces it. Folding the remaining workspace features (reader, study tools, personas) into the app is a later step.
- The sample PDFs contain illustrative text, not real merSETA data. Replace them with real documents.

## Rules
- Do not commit keys, passwords or admin codes.
- Use only approved data. No personal information in uploaded documents or the library.

## Going live (Phase 1)
- `assets/config.js` mode `mock` (default, in-browser demo) or `live` (Supabase).
- `supabase/schema.sql`: tables, security rules, private file bucket. Not yet tested on a real project.
- `assets/repo-api.live.js`: the live data layer. Same methods as the mock.
- `scripts/seed_documents.py`: bulk-load PDFs (service key stays on your machine).
- `docs/DEPLOY.md`: GitHub, Netlify, Supabase steps. `docs/PHASE1_HANDOVER.md`: who does what until end of January.
- `scripts/make_metadata_csv.py`: drafts the metadata CSV from a folder of PDFs (org and collection come from the folders).
- `docs/DATASET_BRIEF.md`: what the R&D interns prepare.
