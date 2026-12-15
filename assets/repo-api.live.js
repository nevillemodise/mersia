/* merSIA National Repository: LIVE data layer (Supabase).
 * Same method names and return shapes as repo-api.js (the mock), so the UI does not change.
 * Loaded instead of repo-api.js when assets/config.js has mode: "live".
 * Needs supabase-js v2 loaded first. Schema and security rules: supabase/schema.sql.
 * Status: written to match the schema, NOT yet run against a real project. Test each method. */
(function () {
  "use strict";
  var C = window.MERSIA_CONFIG || {};
  var sb = window.supabase.createClient(C.apiBase, C.publicKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  var BUCKET = "documents", EMPTY = { admin: false, name: "", email: "", role: "" }, SESSION = clone(EMPTY);

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function fail(code) { var e = new Error(code); e.code = code; return e; }
  function ok(res) { if (res.error) { var e = new Error(res.error.message); e.code = res.error.code === "42501" ? "forbidden" : (res.error.code || "failed"); throw e; } return res.data; }
  function ms(t) { return t ? Date.parse(t) : 0; }
  async function uid() { var r = await sb.auth.getSession(); return r.data.session ? r.data.session.user.id : ""; }

  function mapDoc(d) {
    return { id: d.id, status: d.status, title: d.title, authors: d.authors || [], year: d.year || "", period: d.period || "", org: d.org || "", type: d.type || "", collection: d.collection_id || "",
      doi: d.doi || "", url: d.url || "", abstract: d.abstract || "", keywords: d.keywords || [], fileName: d.file_name || "", size: d.size_bytes || 0, pages: d.pages || 0,
      sha256: d.sha256 || "", duplicateOf: d.duplicate_of || "", thumb: "", submittedAt: ms(d.submitted_at), approvedAt: ms(d.approved_at), submitter: d.submitter_name || "",
      submitterOrg: d.submitter_org || "", submitterEmail: d.submitter_email || "", note: d.note || "", rightsConfirmed: !!d.rights_confirmed, downloads: d.downloads || 0,
      indexed: !!d.indexed, passages: d.passages || 0, reason: d.rejected_reason || "", token: "" };
  }
  function mapSug(s) { return { id: s.id, title: s.title, link: s.link || "", why: s.why || "", collection: s.collection_id || "", by: s.by_name || "", votes: s.votes || 0, status: s.status, note: s.note || "", linkedDoc: s.linked_document || "", createdAt: ms(s.created_at) }; }
  function docPatch(p) {
    var o = {}; if (p.title != null) o.title = String(p.title).trim(); if (p.year != null) o.year = String(p.year).trim(); if (p.period != null) o.period = String(p.period).trim().slice(0, 20); if (p.org != null) o.org = String(p.org).trim();
    if (p.type != null) o.type = String(p.type).trim(); if (p.collection != null) o.collection_id = p.collection || null; if (p.doi != null) o.doi = String(p.doi).trim();
    if (p.url != null) o.url = String(p.url).trim(); if (p.abstract != null) o.abstract = String(p.abstract).trim();
    if (p.authors) o.authors = p.authors.map(function (a) { return String(a).trim(); }).filter(Boolean); if (p.keywords) o.keywords = p.keywords.map(function (a) { return String(a).trim(); }).filter(Boolean);
    return o;
  }
  async function sha256(buf) { try { var h = await crypto.subtle.digest("SHA-256", buf); return Array.from(new Uint8Array(h)).map(function (b) { return b.toString(16).padStart(2, "0"); }).join(""); } catch (e) { return ""; } }
  function needAdmin() { if (!SESSION.admin) throw fail("forbidden"); }

  async function loadSession(sess) {
    if (!sess) { SESSION = clone(EMPTY); return; }
    var p = ok(await sb.from("profiles").select("name,email,role").eq("id", sess.user.id).maybeSingle()) || {};
    SESSION = { admin: p.role === "admin", role: p.role || "contributor", name: p.name || (sess.user.user_metadata && sess.user.user_metadata.name) || "", email: p.email || sess.user.email || "" };
  }
  sb.auth.onAuthStateChange(function (ev, sess) {
    setTimeout(async function () { try { await loadSession(sess); if (window.__repo) window.__repo.render(); } catch (e) {} }, 0);
  });

  var API = {
    /* ---------- auth. Magic link by email. Roles come from profiles.role, set by an admin in SQL ---------- */
    live: true,
    async signIn(name, email) {
      name = String(name || "").trim(); email = String(email || "").trim();
      if (!/^\S+@\S+\.\S+$/.test(email)) throw fail("bad_details");
      ok(await sb.auth.signInWithOtp({ email: email, options: { data: { name: name }, emailRedirectTo: location.origin + location.pathname } }));
      return { pending: true };
    },
    async login() { throw fail("use_email_link"); },
    logout() { SESSION = clone(EMPTY); sb.auth.signOut(); },
    session() { return clone(SESSION); },
    async restore() { var r = await sb.auth.getSession(); await loadSession(r.data.session); return clone(SESSION); },

    /* ---------- collections ---------- */
    async listCollections() {
      var cs = ok(await sb.from("collections").select("*").order("sort_order")), ds = ok(await sb.from("documents").select("collection_id").eq("status", "approved"));
      return cs.map(function (c) { return { id: c.id, name: c.name, description: c.description || "", order: c.sort_order, count: ds.filter(function (d) { return d.collection_id === c.id; }).length }; });
    },
    async createCollection(name, description) {
      needAdmin(); name = String(name || "").trim(); if (!name) throw fail("name_required");
      var cnt = ok(await sb.from("collections").select("id")).length;
      var r = ok(await sb.from("collections").insert({ name: name.slice(0, 60), description: String(description || "").slice(0, 200), sort_order: cnt + 1 }).select().single());
      return { id: r.id, name: r.name, description: r.description };
    },
    async updateCollection(id, patch) { needAdmin(); var o = {}; if (patch.name != null) o.name = String(patch.name).trim().slice(0, 60); if (patch.description != null) o.description = String(patch.description).slice(0, 200); ok(await sb.from("collections").update(o).eq("id", id)); },
    async deleteCollection(id) {
      needAdmin(); var n = ok(await sb.from("documents").select("id").eq("collection_id", id).limit(1));
      if (n.length) throw fail("not_empty"); ok(await sb.from("collections").delete().eq("id", id));
    },

    /* ---------- documents ---------- */
    async listDocuments(opts) {
      opts = opts || {}; var st = opts.status || "approved"; if (st !== "approved") needAdmin();
      var q = sb.from("documents").select("*").limit(1000); if (st !== "all") q = q.eq("status", st);
      if (opts.collection) q = q.eq("collection_id", opts.collection); if (opts.type) q = q.eq("type", opts.type); if (opts.year) q = q.eq("year", String(opts.year));
      var ds = ok(await q).map(mapDoc), s = String(opts.q || "").toLowerCase().trim();
      // Phase 1: filter in the browser. With thousands of documents, move this to a Postgres full-text search.
      if (s) ds = ds.filter(function (d) { return [d.title, d.authors.join(" "), d.org, d.abstract, d.keywords.join(" "), d.type, d.fileName].join(" ").toLowerCase().indexOf(s) > -1; });
      var by = opts.sort || "newest";
      ds.sort(function (a, b) { if (by === "title") return a.title.localeCompare(b.title); if (by === "year") return (Number(b.year) || 0) - (Number(a.year) || 0); if (by === "downloads") return b.downloads - a.downloads; return (b.approvedAt || b.submittedAt) - (a.approvedAt || a.submittedAt); });
      return ds;
    },
    async getDocument(id) { var d = ok(await sb.from("documents").select("*").eq("id", id).maybeSingle()); return d ? mapDoc(d) : null; },
    async createDocument(file, meta, opts) {
      opts = opts || {}; var direct = !!opts.direct, me = await uid(); if (!me) throw fail("forbidden"); if (direct) needAdmin();
      if (!file || (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name || ""))) throw fail("pdf_only");
      if (file.size > 25 * 1024 * 1024) throw fail("too_big");
      var title = String(meta.title || "").trim(); if (!title) throw fail("title_required");
      var buf = await file.arrayBuffer(), hash = await sha256(buf), dup = hash ? ok(await sb.from("documents").select("id").eq("sha256", hash).limit(1)) : [];
      var id = crypto.randomUUID(), path = me + "/" + id + ".pdf";
      var up = await sb.storage.from(BUCKET).upload(path, new Blob([buf], { type: "application/pdf" }), { contentType: "application/pdf" }); if (up.error) throw fail("upload_failed");
      var row = Object.assign(docPatch(meta), { id: id, title: title.slice(0, 240), file_path: path, file_name: file.name, size_bytes: file.size, pages: Number(meta.pages) || 0, sha256: hash,
        duplicate_of: dup[0] ? dup[0].id : null, submitted_by: me, submitter_name: String(meta.submitter || SESSION.name || "").slice(0, 80), submitter_org: String(meta.submitterOrg || "").slice(0, 120),
        submitter_email: String(meta.submitterEmail || SESSION.email || "").slice(0, 120), note: String(meta.note || "").slice(0, 500), rights_confirmed: !!meta.rightsConfirmed,
        status: direct ? "approved" : "pending" });
      if (direct) { row.approved_at = new Date().toISOString(); row.approved_by = me; }
      var ins = await sb.from("documents").insert(row);
      if (ins.error) { await sb.storage.from(BUCKET).remove([path]); throw fail("failed"); }
      return { id: id, token: "", status: row.status, duplicateOf: dup[0] ? dup[0].id : "" };
    },
    async updateDocument(id, patch) { needAdmin(); ok(await sb.from("documents").update(docPatch(patch)).eq("id", id)); return this.getDocument(id); },
    async approve(id, patch) {
      needAdmin(); var o = patch ? docPatch(patch) : {}; o.status = "approved"; o.approved_at = new Date().toISOString(); o.approved_by = await uid(); o.rejected_reason = "";
      ok(await sb.from("documents").update(o).eq("id", id)); return this.getDocument(id);
    },
    async reject(id, reason) { needAdmin(); ok(await sb.from("documents").update({ status: "rejected", rejected_reason: String(reason || "").slice(0, 300) }).eq("id", id)); return this.getDocument(id); },
    async unpublish(id) { needAdmin(); ok(await sb.from("documents").update({ status: "pending", approved_at: null }).eq("id", id)); return this.getDocument(id); },
    async removeDocument(id) {
      needAdmin(); var d = ok(await sb.from("documents").select("file_path").eq("id", id).maybeSingle());
      ok(await sb.from("documents").delete().eq("id", id)); if (d && d.file_path) await sb.storage.from(BUCKET).remove([d.file_path]);
    },
    async mine(refs) {
      var ids = refs.map(function (r) { return r.id; }); if (!ids.length) return [];
      var rows = ok(await sb.from("documents").select("id,title,status,rejected_reason,submitted_at").in("id", ids)), by = {}; rows.forEach(function (r) { by[r.id] = r; });
      return refs.map(function (r) { var d = by[r.id]; return d ? { id: d.id, title: d.title, status: d.status, reason: d.rejected_reason || "", submittedAt: ms(d.submitted_at) } : { id: r.id, status: "gone" }; });
    },
    async withdraw(id) {
      var d = ok(await sb.from("documents").select("file_path,status").eq("id", id).maybeSingle()); if (!d) throw fail("not_found"); if (d.status === "approved") throw fail("already_published");
      ok(await sb.from("documents").delete().eq("id", id)); await sb.storage.from(BUCKET).remove([d.file_path]);
    },
    async getFileURL(id, count) {
      var d = ok(await sb.from("documents").select("file_path").eq("id", id).maybeSingle()); if (!d) return "";
      var r = await sb.storage.from(BUCKET).createSignedUrl(d.file_path, 3600); if (r.error) return "";
      if (count) sb.rpc("increment_downloads", { doc: id }); return r.data.signedUrl;
    },

    /* ---------- Phase 2: indexing and Ask. Not connected yet ---------- */
    async reindex() { return { ok: false, passages: 0 }; },
    async indexStatus() { return { documents: 0, indexed: 0, passages: 0 }; },
    async search() { return { terms: [], hits: [], searched: 0 }; },

    /* ---------- suggestions ---------- */
    async listSuggestions(opts) {
      opts = opts || {}; var q = sb.from("suggestions").select("*"); if (opts.status) q = q.eq("status", opts.status);
      return ok(await q).map(mapSug).sort(function (a, b) { return b.votes - a.votes || b.createdAt - a.createdAt; });
    },
    async createSuggestion(s) {
      var me = await uid(); if (!me) throw fail("forbidden"); var title = String(s.title || "").trim(); if (!title) throw fail("title_required");
      var r = ok(await sb.from("suggestions").insert({ title: title.slice(0, 240), link: String(s.link || "").slice(0, 300), why: String(s.why || "").slice(0, 600), collection_id: s.collection || null, suggested_by: me, by_name: String(s.by || SESSION.name || "").slice(0, 80) }).select().single());
      return mapSug(r);
    },
    async vote(id) { return ok(await sb.rpc("vote_suggestion", { sid: id })); },
    async updateSuggestion(id, patch) {
      needAdmin(); var o = {}; if (patch.status != null) o.status = patch.status; if (patch.note != null) o.note = patch.note; if (patch.linkedDoc != null) o.linked_document = patch.linkedDoc || null;
      ok(await sb.from("suggestions").update(o).eq("id", id));
    },
    async deleteSuggestion(id) { needAdmin(); ok(await sb.from("suggestions").delete().eq("id", id)); },

    /* ---------- admin ---------- */
    async activity(limit) { needAdmin(); return ok(await sb.from("activity_log").select("*").order("ts", { ascending: false }).limit(limit || 60)).map(function (x) { return { id: x.id, ts: ms(x.ts), who: x.actor_name || "System", action: x.action, docId: x.document_id || "", title: x.title, detail: x.detail }; }); },
    async stats() {
      needAdmin(); var d = ok(await sb.from("documents").select("status,downloads")), s = ok(await sb.from("suggestions").select("status"));
      return { published: d.filter(function (x) { return x.status === "approved"; }).length, pending: d.filter(function (x) { return x.status === "pending"; }).length, rejected: d.filter(function (x) { return x.status === "rejected"; }).length,
        suggestions: s.filter(function (x) { return x.status === "open"; }).length, downloads: d.reduce(function (n, x) { return n + (x.downloads || 0); }, 0), passages: 0 };
    },
    async resetDemo() {},
    async seed() {}
  };
  window.RepoAPI = API;
})();
