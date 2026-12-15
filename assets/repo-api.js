/* merSIA National Repository: data layer (MOCK).
 * Everything the UI needs goes through window.RepoAPI. Each method maps to one
 * future REST endpoint (see docs/BACKEND_SPEC.md). To go live, replace the
 * bodies with fetch() calls and keep the signatures. The UI does not change.
 * Demo storage: IndexedDB (PDF files + records). Nothing leaves the browser. */
(function () {
  "use strict";
  var DB = "mersia_repo_v2", V = 1, db;
  var DEMO_ADMIN_CODE = "demo";            // demo only. Real auth comes with the backend.
  var STATUS = ["pending", "approved", "rejected"];

  function open() {
    return new Promise(function (res, rej) {
      if (db) return res(db);
      var r = indexedDB.open(DB, V);
      r.onupgradeneeded = function () {
        var d = r.result;
        ["docs", "files", "chunks", "collections", "suggestions", "log", "meta"].forEach(function (n) {
          if (!d.objectStoreNames.contains(n)) d.createObjectStore(n, { keyPath: "id" });
        });
      };
      r.onsuccess = function () { db = r.result; res(db); };
      r.onerror = function () { rej(r.error); };
    });
  }
  function tx(store, mode, fn) {
    return open().then(function (d) {
      return new Promise(function (res, rej) {
        var t = d.transaction(store, mode), s = t.objectStore(store), out = fn(s);
        t.oncomplete = function () { res(out instanceof IDBRequest ? out.result : undefined); };
        t.onerror = function () { rej(t.error); };
      });
    });
  }
  function all(store) { return tx(store, "readonly", function (s) { return s.getAll(); }); }
  function get(store, id) { return tx(store, "readonly", function (s) { return s.get(id); }); }
  function put(store, v) { return tx(store, "readwrite", function (s) { s.put(v); }); }
  function del(store, id) { return tx(store, "readwrite", function (s) { s.delete(id); }); }
  function uid(p) { return (p || "x") + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4); }
  function now() { return Date.now(); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  var SESSION = { admin: false, name: "", email: "", role: "" };
  function needAdmin() { if (!SESSION.admin) { var e = new Error("forbidden"); e.code = "forbidden"; throw e; } }
  function stripFile(d) { var o = clone(d); return o; }

  async function sha256(buf) {
    try {
      var h = await crypto.subtle.digest("SHA-256", buf), a = Array.from(new Uint8Array(h));
      return a.map(function (b) { return b.toString(16).padStart(2, "0"); }).join("");
    } catch (e) { return ""; }
  }
  async function log(action, doc, detail) {
    await put("log", { id: uid("l"), ts: now(), who: SESSION.admin ? (SESSION.name || "Admin") : "Visitor", action: action, docId: doc ? doc.id : "", title: doc ? doc.title : "", detail: detail || "" });
  }

  /* ---------- indexing and search (mock of the backend retrieval service) ---------- */
  async function dropChunks(docId) {
    var cs = await all("chunks"); for (var i = 0; i < cs.length; i++) if (cs[i].docId === docId) await del("chunks", cs[i].id);
  }
  async function indexDoc(id) {
    var d = await get("docs", id), f = await get("files", id); if (!d) return { ok: false };
    await dropChunks(id); d.indexed = false; d.passages = 0;
    if (d.status === "approved" && f && f.blob && window.RepoIndexer) {
      var pgs = await window.RepoIndexer.pages(f.blob);
      if (pgs) {
        var n = 0;
        for (var i = 0; i < pgs.length; i++) { var cs = window.RepoIndexer.chunk(pgs[i]); for (var j = 0; j < cs.length; j++) { await put("chunks", { id: id + "_" + pgs[i].page + "_" + j, docId: id, page: cs[j].page, text: cs[j].text }); n++; } }
        d.indexed = n > 0; d.passages = n; d.indexedAt = now(); if (!d.pages) d.pages = pgs.length;
      }
    }
    await put("docs", d); return { ok: d.indexed, passages: d.passages };
  }

  var API = {
    /* ---------- session (POST /auth/login, POST /auth/logout) ---------- */
    async login(code, name) {
      if (String(code).trim() !== DEMO_ADMIN_CODE) { var e = new Error("bad_code"); e.code = "bad_code"; throw e; }
      SESSION = { admin: true, role: "admin", email: "", name: (name || "Admin").slice(0, 60) };
      try { sessionStorage.setItem("mersia_repo_admin", JSON.stringify(SESSION)); } catch (x) {}
      await log("signed_in");
      return clone(SESSION);
    },
    /* Contributor sign in (POST /auth/signin). Demo: name and email only. Real: email link or Wits SSO. */
    async signIn(name, email) {
      name = String(name || "").trim().slice(0, 60); email = String(email || "").trim().slice(0, 120);
      if (!name || !/^\S+@\S+\.\S+$/.test(email)) { var e = new Error("bad_details"); e.code = "bad_details"; throw e; }
      SESSION = { admin: false, role: "contributor", name: name, email: email };
      try { sessionStorage.setItem("mersia_repo_admin", JSON.stringify(SESSION)); } catch (x) {}
      return clone(SESSION);
    },
    logout() { SESSION = { admin: false, name: "", email: "", role: "" }; try { sessionStorage.removeItem("mersia_repo_admin"); } catch (x) {} },
    session() { return clone(SESSION); },
    restore() { try { var s = JSON.parse(sessionStorage.getItem("mersia_repo_admin") || "null"); if (s && (s.admin || s.role === "contributor")) SESSION = s; } catch (x) {} return clone(SESSION); },

    /* ---------- collections (GET/POST/PATCH/DELETE /collections) ---------- */
    async listCollections() {
      var cs = await all("collections"), ds = await all("docs");
      return cs.sort(function (a, b) { return (a.order || 0) - (b.order || 0); }).map(function (c) {
        c = clone(c); c.count = ds.filter(function (d) { return d.collection === c.id && d.status === "approved"; }).length; return c;
      });
    },
    async createCollection(name, description) {
      needAdmin(); name = String(name || "").trim().slice(0, 60); if (!name) throw new Error("name_required");
      var cs = await all("collections"), c = { id: uid("c"), name: name, description: String(description || "").slice(0, 200), order: cs.length + 1 };
      await put("collections", c); await log("collection_created", null, name); return c;
    },
    async updateCollection(id, patch) {
      needAdmin(); var c = await get("collections", id); if (!c) throw new Error("not_found");
      if (patch.name != null) c.name = String(patch.name).trim().slice(0, 60) || c.name;
      if (patch.description != null) c.description = String(patch.description).slice(0, 200);
      await put("collections", c); await log("collection_updated", null, c.name); return c;
    },
    async deleteCollection(id) {
      needAdmin(); var ds = await all("docs");
      if (ds.some(function (d) { return d.collection === id; })) { var e = new Error("not_empty"); e.code = "not_empty"; throw e; }
      var c = await get("collections", id); await del("collections", id); await log("collection_deleted", null, c ? c.name : id);
    },

    /* ---------- documents (GET /documents, POST /documents, PATCH /documents/:id ...) ---------- */
    /* Public: approved only. Admin can pass status. */
    async listDocuments(opts) {
      opts = opts || {}; var ds = await all("docs"), q = String(opts.q || "").toLowerCase().trim();
      var st = opts.status || "approved";
      if (st !== "approved") needAdmin();
      ds = ds.filter(function (d) { return st === "all" ? true : d.status === st; });
      if (opts.collection) ds = ds.filter(function (d) { return d.collection === opts.collection; });
      if (opts.type) ds = ds.filter(function (d) { return d.type === opts.type; });
      if (opts.year) ds = ds.filter(function (d) { return String(d.year) === String(opts.year); });
      if (q) ds = ds.filter(function (d) {
        return [d.title, (d.authors || []).join(" "), d.org, d.abstract, (d.keywords || []).join(" "), d.type, d.fileName].join(" ").toLowerCase().indexOf(q) > -1;
      });
      var by = opts.sort || "newest";
      ds.sort(function (a, b) {
        if (by === "title") return a.title.localeCompare(b.title);
        if (by === "year") return (Number(b.year) || 0) - (Number(a.year) || 0);
        if (by === "downloads") return (b.downloads || 0) - (a.downloads || 0);
        return (b.approvedAt || b.submittedAt || 0) - (a.approvedAt || a.submittedAt || 0);
      });
      return ds.map(stripFile);
    },
    async getDocument(id) { var d = await get("docs", id); if (!d) return null; if (d.status !== "approved" && !SESSION.admin) return null; return clone(d); },
    /* Contributor submission (needs no login) or admin direct upload (auto-published). */
    async createDocument(file, meta, opts) {
      opts = opts || {};
      if (!file || file.type !== "application/pdf" && !/\.pdf$/i.test(file.name || "")) { var e1 = new Error("pdf_only"); e1.code = "pdf_only"; throw e1; }
      if (file.size > 25 * 1024 * 1024) { var e2 = new Error("too_big"); e2.code = "too_big"; throw e2; }
      var title = String(meta.title || "").trim(); if (!title) { var e3 = new Error("title_required"); e3.code = "title_required"; throw e3; }
      var buf = await file.arrayBuffer(), hash = await sha256(buf), direct = !!opts.direct;
      if (direct) needAdmin();
      var dup = (await all("docs")).filter(function (d) { return hash && d.sha256 === hash; })[0];
      var id = uid("d"), token = uid("t");
      var rec = {
        id: id, token: token, status: direct ? "approved" : "pending", title: title.slice(0, 240),
        authors: (meta.authors || []).map(function (a) { return String(a).trim(); }).filter(Boolean).slice(0, 30),
        year: /^(19|20)\d\d$/.test(String(meta.year || "")) ? String(meta.year) : "", period: String(meta.period || "").trim().slice(0, 20), org: String(meta.org || "").slice(0, 120),
        type: meta.type || "Report", collection: meta.collection || "", doi: String(meta.doi || "").trim(), url: String(meta.url || "").trim(),
        abstract: String(meta.abstract || "").slice(0, 1500), keywords: (meta.keywords || []).map(function (k) { return String(k).trim(); }).filter(Boolean).slice(0, 12),
        fileName: file.name, size: file.size, pages: Number(meta.pages) || 0, sha256: hash, duplicateOf: dup ? dup.id : "", thumb: meta.thumb || "",
        submittedAt: now(), submitter: String(meta.submitter || (direct ? SESSION.name : "")).slice(0, 80), submitterOrg: String(meta.submitterOrg || "").slice(0, 120),
        submitterEmail: String(meta.submitterEmail || "").slice(0, 120), note: String(meta.note || "").slice(0, 500),
        rightsConfirmed: !!meta.rightsConfirmed, downloads: 0, indexed: false, reason: ""
      };
      if (direct) { rec.approvedAt = now(); rec.approvedBy = SESSION.name || "Admin"; }
      await put("files", { id: id, blob: new Blob([buf], { type: "application/pdf" }) });
      await put("docs", rec);
      await log(direct ? "uploaded_and_published" : "submitted", rec);
      if (direct) await indexDoc(id);
      return { id: id, token: token, status: rec.status, duplicateOf: rec.duplicateOf };
    },
    async updateDocument(id, patch) {
      needAdmin(); var d = await get("docs", id); if (!d) throw new Error("not_found");
      ["title", "year", "period", "org", "type", "collection", "doi", "url", "abstract"].forEach(function (k) { if (patch[k] != null) d[k] = String(patch[k]).trim(); });
      if (patch.authors) d.authors = patch.authors; if (patch.keywords) d.keywords = patch.keywords;
      await put("docs", d); await log("edited", d); return clone(d);
    },
    async approve(id, patch) {
      needAdmin(); var d = await get("docs", id); if (!d) throw new Error("not_found");
      if (patch) { ["title", "year", "period", "org", "type", "collection", "doi", "url", "abstract"].forEach(function (k) { if (patch[k] != null) d[k] = String(patch[k]).trim(); }); if (patch.authors) d.authors = patch.authors; if (patch.keywords) d.keywords = patch.keywords; }
      d.status = "approved"; d.approvedAt = now(); d.approvedBy = SESSION.name || "Admin"; d.reason = "";
      await put("docs", d); await log("approved", d); await indexDoc(id); return clone(await get("docs", id));
    },
    async reject(id, reason) {
      needAdmin(); var d = await get("docs", id); if (!d) throw new Error("not_found");
      d.status = "rejected"; d.reason = String(reason || "").slice(0, 300); d.rejectedAt = now();
      await put("docs", d); await dropChunks(id); await log("rejected", d, d.reason); return clone(d);
    },
    async unpublish(id) {
      needAdmin(); var d = await get("docs", id); if (!d) throw new Error("not_found");
      d.status = "pending"; delete d.approvedAt; d.indexed = false; d.passages = 0; await put("docs", d); await dropChunks(id); await log("unpublished", d); return clone(d);
    },
    async removeDocument(id) {
      needAdmin(); var d = await get("docs", id); await del("docs", id); await del("files", id); await dropChunks(id); await log("deleted", d || { id: id, title: id });
    },
    async mine(refs) {   // GET /documents/mine?ids=..  (contributors check status with their token)
      var out = []; for (var i = 0; i < refs.length; i++) {
        var d = await get("docs", refs[i].id);
        out.push(d && d.token === refs[i].token ? { id: d.id, title: d.title, status: d.status, reason: d.reason || "", submittedAt: d.submittedAt } : { id: refs[i].id, status: "gone" });
      } return out;
    },
    async withdraw(id, token) {
      var d = await get("docs", id); if (!d || d.token !== token) throw new Error("not_found");
      if (d.status === "approved") { var e = new Error("already_published"); e.code = "already_published"; throw e; }
      await del("docs", id); await del("files", id); await dropChunks(id);
    },
    async getFileURL(id, count) {   // GET /documents/:id/file  (stream). Mock returns a blob URL.
      var d = await get("docs", id), f = await get("files", id);
      if (!d || !f || !f.blob) return "";
      if (d.status !== "approved" && !SESSION.admin) return "";
      if (count) { d.downloads = (d.downloads || 0) + 1; await put("docs", d); }
      return URL.createObjectURL(f.blob);
    },

    /* ---------- retrieval (POST /ask/search). Only APPROVED, indexed documents are searched. ---------- */
    async reindex(id) { needAdmin(); var r = await indexDoc(id); await log("reindexed", await get("docs", id), r.passages + " passages"); return r; },
    async indexStatus() { var ds = (await all("docs")).filter(function (d) { return d.status === "approved"; }); return { documents: ds.length, indexed: ds.filter(function (d) { return d.indexed; }).length, passages: ds.reduce(function (n, d) { return n + (d.passages || 0); }, 0) }; },
    async search(query, scope, k) {
      scope = scope || {}; k = k || 6;
      var docs = (await all("docs")).filter(function (d) { return d.status === "approved" && d.indexed; });
      if (scope.type === "collection") docs = docs.filter(function (d) { return d.collection === scope.id; });
      if (scope.type === "doc") docs = docs.filter(function (d) { return d.id === scope.id; });
      var byId = {}; docs.forEach(function (d) { byId[d.id] = d; });
      var chunks = (await all("chunks")).filter(function (c) { return byId[c.docId]; });
      var qt = window.RepoIndexer.terms(query); if (!qt.length || !chunks.length) return { terms: qt, hits: [], searched: docs.length };
      var toks = chunks.map(function (c) { return window.RepoIndexer.terms(c.text); }), N = chunks.length, avg = toks.reduce(function (n, t) { return n + t.length; }, 0) / N || 1, df = {};
      qt.forEach(function (t) { df[t] = toks.filter(function (ts) { return ts.indexOf(t) > -1; }).length; });
      var hits = chunks.map(function (c, i) {
        var tf = {}; toks[i].forEach(function (t) { tf[t] = (tf[t] || 0) + 1; }); var sc = 0, matched = 0;
        qt.forEach(function (t) { if (!tf[t]) return; matched++; var idf = Math.log(1 + (N - df[t] + 0.5) / (df[t] + 0.5)); sc += idf * (tf[t] * 2.5) / (tf[t] + 1.5 * (0.25 + 0.75 * toks[i].length / avg)); });
        return { score: sc, matched: matched, ratio: matched / qt.length, page: c.page, text: c.text, doc: clone(byId[c.docId]) };
      }).filter(function (h) { return h.score > 0; }).sort(function (a, b) { return b.score - a.score; }).slice(0, k);
      return { terms: qt, hits: hits, searched: docs.length };
    },

    /* ---------- suggestions (GET/POST /suggestions, POST /suggestions/:id/vote, PATCH ...) ---------- */
    async listSuggestions(opts) {
      opts = opts || {}; var s = await all("suggestions");
      if (!SESSION.admin) s = s.filter(function (x) { return x.status !== "declined"; });
      if (opts.status) s = s.filter(function (x) { return x.status === opts.status; });
      return s.sort(function (a, b) { return (b.votes || 0) - (a.votes || 0) || b.createdAt - a.createdAt; }).map(clone);
    },
    async createSuggestion(s) {
      var title = String(s.title || "").trim(); if (!title) { var e = new Error("title_required"); e.code = "title_required"; throw e; }
      var rec = { id: uid("s"), title: title.slice(0, 240), link: String(s.link || "").trim().slice(0, 300), why: String(s.why || "").slice(0, 600), collection: s.collection || "",
        by: String(s.by || "").slice(0, 80), votes: 1, status: "open", note: "", linkedDoc: "", createdAt: now() };
      await put("suggestions", rec); await log("suggestion_created", null, rec.title); return rec;
    },
    async vote(id) { var s = await get("suggestions", id); if (!s) throw new Error("not_found"); s.votes = (s.votes || 0) + 1; await put("suggestions", s); return s.votes; },
    async updateSuggestion(id, patch) {
      needAdmin(); var s = await get("suggestions", id); if (!s) throw new Error("not_found");
      ["status", "note", "linkedDoc"].forEach(function (k) { if (patch[k] != null) s[k] = patch[k]; });
      await put("suggestions", s); await log("suggestion_" + s.status, null, s.title); return s;
    },
    async deleteSuggestion(id) { needAdmin(); await del("suggestions", id); },

    /* ---------- admin extras (GET /admin/log, GET /admin/stats) ---------- */
    async activity(limit) { needAdmin(); var l = await all("log"); return l.sort(function (a, b) { return b.ts - a.ts; }).slice(0, limit || 60); },
    async stats() {
      needAdmin(); var d = await all("docs"), s = await all("suggestions");
      return {
        published: d.filter(function (x) { return x.status === "approved"; }).length,
        pending: d.filter(function (x) { return x.status === "pending"; }).length,
        rejected: d.filter(function (x) { return x.status === "rejected"; }).length,
        suggestions: s.filter(function (x) { return x.status === "open"; }).length,
        downloads: d.reduce(function (n, x) { return n + (x.downloads || 0); }, 0),
        passages: d.reduce(function (n, x) { return n + (x.status === "approved" ? (x.passages || 0) : 0); }, 0)
      };
    },
    async resetDemo() { var d = await open(); d.close(); db = null; await new Promise(function (r) { var q = indexedDB.deleteDatabase(DB); q.onsuccess = q.onerror = q.onblocked = function () { r(); }; }); try { localStorage.removeItem("mersia_repo_subs"); localStorage.removeItem("mersia_repo_votes"); } catch (x) {} },

    /* ---------- demo seed (not part of the real API) ---------- */
    async seed() {
      var m = await get("meta", "seeded"); if (m) return;
      var cols = [
        ["Sector Skills Plans", "Annual SSPs and updates for the MER sector."],
        ["Annual Reports and Plans", "Annual reports and Annual Performance Plans."],
        ["Research Reports", "Commissioned and academic research on the sector."],
        ["Labour-Market Data", "Datasets, snapshots and statistical releases."],
        ["Wits REAL", "Research from the Wits REAL centre."],
        ["Policy and Legislation", "Policy notes, frameworks and regulation."]
      ];
      var ids = []; for (var i = 0; i < cols.length; i++) { var c = { id: "c" + (i + 1), name: cols[i][0], description: cols[i][1], order: i + 1 }; ids.push(c.id); await put("collections", c); }
      var seedDocs = [
        ["sample-ssp-mer.pdf", "Sample: MER Sector Skills Plan (illustrative)", ["merSETA Research Unit"], "2026", "merSETA", "Sector Skills Plan", ids[0], "approved", ["scarce skills", "MER", "planning"], 4],
        ["sample-annual-report.pdf", "Sample: Annual Performance Plan extract (illustrative)", ["merSETA"], "2025", "merSETA", "Annual Performance Plan", ids[1], "approved", ["targets", "performance"], 3],
        ["sample-real-brief.pdf", "Sample: Wits REAL research brief on 4IR skills (illustrative)", ["Wits REAL"], "2025", "Wits REAL", "Research brief", ids[4], "approved", ["4IR", "skills"], 3],
        ["sample-labour-market.pdf", "Sample: Labour-market snapshot for artisan occupations (illustrative)", ["Research Team"], "2024", "merSETA", "Labour-market data", ids[3], "approved", ["artisans", "occupations"], 3],
        ["sample-policy.pdf", "Sample: Policy note on apprenticeship funding (illustrative)", ["Policy Unit"], "2024", "merSETA", "Policy note", ids[5], "approved", ["apprenticeships", "funding"], 2],
        ["sample-submission-tvet.pdf", "Sample submission: TVET partner survey on artisan pipelines", ["Sample TVET College"], "2026", "Sample TVET College", "Report", ids[2], "pending", ["TVET", "pipeline"], 3],
        ["sample-submission-employer.pdf", "Sample submission: Employer notes on apprenticeship placement", ["Sample Employer Forum"], "2026", "Sample Employer Forum", "Report", ids[2], "pending", ["employers", "placement"], 2]
      ];
      for (var j = 0; j < seedDocs.length; j++) {
        var s = seedDocs[j], blob = null, size = 0;
        try { var r = await fetch("assets/samples/" + s[0]); if (r.ok) { blob = await r.blob(); size = blob.size; } } catch (e) {}
        var id = "seed" + (j + 1), t = now() - (j + 1) * 86400e3 * 3;
        var rec = { id: id, token: "seed", status: s[7], title: s[1], authors: s[2], year: s[3], org: s[4], type: s[5], collection: s[6], doi: "", url: "",
          abstract: "Illustrative sample document for the prototype. It is not real merSETA data. An admin replaces it with the real document.", keywords: s[8],
          fileName: s[0], size: size, pages: s[9], sha256: "", duplicateOf: "", thumb: "", submittedAt: t, submitter: s[7] === "pending" ? "Sample contributor" : "Admin", submitterOrg: s[4],
          submitterEmail: "", note: s[7] === "pending" ? "Sample submission for the review queue." : "", rightsConfirmed: true, downloads: [14, 9, 6, 3, 1][j] || 0, indexed: false, reason: "" };
        if (s[7] === "approved") { rec.approvedAt = t; rec.approvedBy = "Admin"; }
        await put("docs", rec); if (blob) await put("files", { id: id, blob: blob });
      }
      var seeded = await all("docs"); for (var q = 0; q < seeded.length; q++) if (seeded[q].status === "approved") await indexDoc(seeded[q].id);
      var sug = [
        ["National Skills Development Plan implementation review", "https://www.dhet.gov.za", "Would help planners compare targets with delivery.", ids[5], 6],
        ["TVET college artisan throughput study, 2020 to 2025", "", "Needed to check the artisan pipeline numbers.", ids[2], 4],
        ["Quarterly Labour Force Survey: manufacturing tables", "", "Latest employment figures for the sector.", ids[3], 2]
      ];
      for (var k = 0; k < sug.length; k++) await put("suggestions", { id: "sg" + k, title: sug[k][0], link: sug[k][1], why: sug[k][2], collection: sug[k][3], by: "Sample user", votes: sug[k][4], status: "open", note: "", linkedDoc: "", createdAt: now() - k * 86400e3 });
      await put("meta", { id: "seeded", v: 1 });
    }
  };
  window.RepoAPI = API;
})();
