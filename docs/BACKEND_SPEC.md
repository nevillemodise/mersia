# National Repository: backend spec (draft for discussion)

The front end (`repository.html`, `assets/repository.js`) is built and talks only to `window.RepoAPI` in `assets/repo-api.js`. That file is a mock that keeps data in the browser. The backend work is to replace each method with a real API call. The UI does not change.

## Rules the system must follow
- The repository holds **PDF files only**, managed by admins.
- Anyone can browse approved documents, submit a PDF for review, and suggest a paper.
- Only an **admin** can approve, reject, edit, unpublish, delete, upload directly, manage collections and triage suggestions.
- Nothing is public until an admin approves it.
- **Only approved documents may ever be indexed for merSIA answers.** Approval status is the gate. This keeps the corpus clean for the research (PhD) work.

## Roles
| Role | Can do |
| --- | --- |
| Visitor | Browse, search, view and download approved PDFs, suggest papers, vote |
| Contributor | Everything a visitor can, plus submit PDFs and track their own submissions (by name and email, or login later) |
| Admin | Everything, plus review queue, publish, edit, delete, collections, suggestion triage, activity log |

## Data model
**Document**
`id, status (pending|approved|rejected), title, authors[], year, org, type, collection_id, doi, url, abstract, keywords[], file_key, file_name, size_bytes, pages, sha256, duplicate_of, submitted_at, submitter_name, submitter_org, submitter_email, note, rights_confirmed, approved_at, approved_by, rejected_reason, downloads, indexed (bool), indexed_at`

**Collection** `id, name, description, order`

**Suggestion** `id, title, link, why, collection_id, by, votes, status (open|sourcing|fulfilled|declined), note, linked_document_id, created_at`

**ActivityLog** `id, ts, actor, action, document_id, title, detail`

## Endpoints (one per RepoAPI method)
| RepoAPI method | Endpoint | Access |
| --- | --- | --- |
| login / logout | `POST /auth/login`, `POST /auth/logout` | public |
| listCollections | `GET /collections` | public |
| create / update / deleteCollection | `POST`, `PATCH`, `DELETE /collections/:id` | admin |
| listDocuments | `GET /documents?q&collection&type&year&sort&status` | public for `approved`; admin for other statuses |
| getDocument | `GET /documents/:id` | public if approved |
| createDocument | `POST /documents` (multipart: file + metadata) | public (status `pending`) or admin with `direct=true` (status `approved`) |
| updateDocument | `PATCH /documents/:id` | admin |
| approve / reject / unpublish | `POST /documents/:id/approve`, `/reject`, `/unpublish` | admin |
| removeDocument | `DELETE /documents/:id` | admin |
| mine / withdraw | `GET /documents/mine`, `DELETE /documents/:id` with submission token | contributor |
| getFileURL | `GET /documents/:id/file` (stream or signed URL). Increments downloads | public if approved |
| listSuggestions / createSuggestion / vote | `GET`, `POST /suggestions`, `POST /suggestions/:id/vote` | public |
| updateSuggestion / deleteSuggestion | `PATCH`, `DELETE /suggestions/:id` | admin |
| activity / stats | `GET /admin/activity`, `GET /admin/stats` | admin |

## Validation and safety
- Accept `application/pdf` only. Check the file signature (`%PDF`), not just the extension. Max 25 MB.
- Compute SHA-256 on upload. If it matches an existing document, flag `duplicate_of` (the UI already shows this to the admin).
- Never serve uploaded files from a path the user controls. Use object storage with signed URLs or a streaming endpoint.
- Rate-limit uploads, suggestions and votes. Add a captcha or login for contributors if abuse appears.
- Admin auth must be real (SSO or accounts with roles). The `demo` code in the mock is for the prototype only. Never commit secrets.
- Keep an activity log of every admin action (the mock already writes one).
- POPIA: contributor name and email are personal data. Store the minimum, restrict who can read it, and set a retention rule.
- Copyright: contributors confirm they may share the file. Decide with Janus whether to store files or only link to them for third-party papers.

## Ask (retrieval) endpoint
| RepoAPI method | Endpoint | Access |
| --- | --- | --- |
| search | `POST /ask/search` with `{ query, scope: { type: all|collection|doc, id }, k }` | public |
| reindex / indexStatus | `POST /documents/:id/reindex`, `GET /index/status` | admin / public |

Search returns the top passages with `document_id`, `page`, `text` and `score`, drawn only from documents that are `approved` and `indexed`. The prototype ranks with BM25 and assembles the answer from the passages. The real build adds the language model on top of the same retrieval, and must still cite document and page for every claim and refuse to answer when nothing supports it.

## Hook for the AI side
When a document becomes `approved`, enqueue an indexing job: extract text per page, chunk with page numbers, store `document_id`, `page`, `text`. Set `indexed=true`. When a document is unpublished or deleted, remove its chunks. merSIA only retrieves from indexed, approved documents, and every answer cites document and page.

## Open questions for the build discussion
1. File storage: local disk, S3-compatible bucket, or Wits infrastructure?
2. Auth: Wits SSO for admins and contributors, or simple accounts first?
3. Hosting: where the API and database live (Wits Core Cluster, cloud, or Netlify functions plus a database)?
4. Store files, or link to the original for third-party papers?
5. Who are the first admins?
