/* merSIA National Repository: UI. Talks only to window.RepoAPI. */
(function () {
  "use strict";
  var API = window.RepoAPI, app = document.getElementById("app"), LIVE = !!(window.MERSIA_CONFIG && window.MERSIA_CONFIG.mode === "live");
  var S = { view: "ask", scope: "all", thread: [], q: "", collection: "", type: "", year: "", sort: "newest", layout: "grid", adminTab: "queue", docId: "" };
  var COLS = [], THUMBS = {}, TYPES = ["Sector Skills Plan", "Annual Performance Plan", "Annual report", "Research report", "Research brief", "Labour-market data", "Policy note", "Thesis", "Report", "Other"];
  var ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/><path d="M10 13h6M10 17h6"/></svg>';

  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function fmtSize(n) { if (!n) return "no file"; return n > 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB"; }
  function fmtDate(t) { return t ? new Date(t).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" }) : ""; }
  function plural(n, w) { return n + " " + w + (n === 1 ? "" : "s"); }
  function colName(id) { var c = COLS.filter(function (x) { return x.id === id; })[0]; return c ? c.name : ""; }
  function toast(m) { var t = $("#toast"); t.textContent = m; t.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(function () { t.classList.remove("on"); }, 3200); }
  function modal(html, wide) { $("#modal").className = "modal" + (wide ? " wide" : ""); $("#modal").innerHTML = '<button class="x" data-close type="button" aria-label="Close">&times;</button>' + html; $("#scrim").classList.add("on"); }
  function closeModal() { $("#scrim").classList.remove("on"); $("#modal").innerHTML = ""; if (ask.res) { var r = ask.res; ask.res = null; r(null); } }
  /* In-page replacement for confirm() and prompt(), which embedded viewers block. Resolves true/string on OK, null on cancel. */
  function ask(title, msg, o) {
    o = o || {};
    return new Promise(function (res) {
      modal("<h3>" + esc(title) + "</h3>" + (msg ? '<p class="meta" style="margin:6px 0 12px">' + esc(msg) + "</p>" : "") + (o.input ? '<div class="f"><input id="ask-in" value="' + esc(o.value || "") + '" maxlength="200"></div>' : "") + '<div style="display:flex;gap:8px;margin-top:10px"><button class="btn' + (o.danger ? " bad" : "") + '" id="ask-ok" type="button">' + esc(o.ok || "OK") + '</button><button class="btn line" id="ask-no" type="button">Cancel</button></div>');
      ask.res = res; if (o.input) setTimeout(function () { var i = $("#ask-in"); if (i) { i.focus(); i.select(); } }, 30);
    });
  }
  function askDone(ok) { var r = ask.res; ask.res = null; var v = ok ? ($("#ask-in") ? $("#ask-in").value.trim() : true) : null; $("#scrim").classList.remove("on"); $("#modal").innerHTML = ""; if (r) r(v); }
  function isAdmin() { return API.session().admin; }
  function signedIn() { return !!API.session().role; }
  function subs() { try { return JSON.parse(localStorage.getItem("mersia_repo_subs") || "[]"); } catch (e) { return []; } }
  function putSubs(a) { try { localStorage.setItem("mersia_repo_subs", JSON.stringify(a.slice(0, 40))); } catch (e) {} }
  function votes() { try { return JSON.parse(localStorage.getItem("mersia_repo_votes") || "[]"); } catch (e) { return []; } }
  function authorLine(d) { var a = d.authors || []; return a.length > 2 ? a[0] + " et al." : a.join(", "); }
  function cite(d) { return [authorLine(d) || d.org, d.year ? "(" + d.year + ")" : "(n.d.)"].filter(Boolean).join(" ") + ". " + d.title + ". " + [d.org, d.doi ? "https://doi.org/" + d.doi.replace(/^https?:\/\/(dx\.)?doi\.org\//, "") : d.url].filter(Boolean).join(". ") + "."; }
  function colOptions(sel, blank) { return (blank ? '<option value="">' + blank + "</option>" : "") + COLS.map(function (c) { return '<option value="' + c.id + '"' + (sel === c.id ? " selected" : "") + ">" + esc(c.name) + "</option>"; }).join(""); }
  function typeOptions(sel) { var t = TYPES.slice(); if (sel && t.indexOf(sel) < 0) t.unshift(sel); return t.map(function (x) { return "<option" + (x === sel ? " selected" : "") + ">" + esc(x) + "</option>"; }).join(""); }

  /* ---------- pdf.js helpers (optional: the page works without it) ---------- */
  var PDFJS = null;
  async function pdfjs() {
    if (PDFJS !== null) return PDFJS;
    try { var base = document.baseURI; var lib = await import(new URL("vendor/pdf.min.mjs", base).href); lib.GlobalWorkerOptions.workerSrc = new URL("vendor/pdf.worker.min.mjs", base).href; PDFJS = lib; } catch (e) { PDFJS = false; }
    return PDFJS;
  }
  async function readPdf(blobOrBuf, wantThumb) {
    var lib = await pdfjs(); if (!lib) return null;
    try {
      var data = blobOrBuf instanceof Blob ? await blobOrBuf.arrayBuffer() : blobOrBuf;
      var doc = await lib.getDocument({ data: data }).promise, info = {}, out = { pages: doc.numPages, title: "", author: "", thumb: "" };
      try { info = (await doc.getMetadata()).info || {}; out.title = info.Title || ""; out.author = info.Author || ""; } catch (e) {}
      if (wantThumb) {
        var p = await doc.getPage(1), vp = p.getViewport({ scale: 1 }), sc = 320 / vp.width, v = p.getViewport({ scale: sc }), c = document.createElement("canvas");
        c.width = v.width; c.height = v.height; await p.render({ canvasContext: c.getContext("2d"), viewport: v }).promise; out.thumb = c.toDataURL("image/jpeg", 0.7);
      }
      return out;
    } catch (e) { return null; }
  }
  async function hydrateThumbs() {
    var els = $$("[data-thumb]");
    for (var i = 0; i < els.length; i++) {
      var id = els[i].getAttribute("data-thumb");
      if (!THUMBS[id]) {
        try { var u = await API.getFileURL(id, false); if (u) { var b = await (await fetch(u)).blob(); var r = await readPdf(b, true); THUMBS[id] = r && r.thumb ? r.thumb : "x"; URL.revokeObjectURL(u); } else THUMBS[id] = "x"; } catch (e) { THUMBS[id] = "x"; }
      }
      if (THUMBS[id] && THUMBS[id] !== "x" && els[i].isConnected) { els[i].style.backgroundImage = "url(" + THUMBS[id] + ")"; els[i].innerHTML = ""; }
    }
  }

  /* ---------- shell ---------- */
  var HASH = { ask: "", browse: "library", contribute: "contribute", suggest: "suggest", notes: "notes", admin: "admin" }, VIEWOF = { "": "ask", library: "browse", contribute: "contribute", suggest: "suggest", notes: "notes", admin: "admin" };
  function setView(v) { S.view = v; location.hash = HASH[v]; render(); window.scrollTo(0, 0); }
  async function render() {
    COLS = await API.listCollections();
    $$("#tabs a").forEach(function (a) { a.classList.toggle("on", a.getAttribute("data-view") === S.view); });
    var se = API.session(), at = $("#admTab"), st2 = $("#signTab");
    at.style.display = se.admin ? "" : "none"; at.textContent = "Admin console";
    st2.textContent = se.role ? se.name + " · Sign out" : "Sign in"; st2.title = se.role ? "Signed in as " + se.role : "";
    $("#hero").style.display = S.view === "browse" ? "" : "none";
    var f = { ask: vAsk, browse: vBrowse, contribute: vContribute, suggest: vSuggest, notes: vNotes, admin: vAdmin }[S.view]; await f();
  }
  async function kpis() {
    var ds = await API.listDocuments({}), pages = ds.reduce(function (n, d) { return n + (d.pages || 0); }, 0);
    $("#kpis").innerHTML = "<span><b>" + ds.length + "</b>documents</span><span><b>" + COLS.length + "</b>collections</span><span><b>" + pages + "</b>pages</span>";
  }

  /* ---------- browse ---------- */
  function cardHtml(d) {
    return '<article class="card" data-open="' + d.id + '"><div class="thumb" data-thumb="' + d.id + '">' + ICON + '</div><div class="b"><h3>' + esc(d.title) + '</h3><div class="meta">' + esc([authorLine(d) || d.org, d.year].filter(Boolean).join(" · ")) + '</div><div class="chips"><span class="chip">' + esc(d.type) + '</span>' + (colName(d.collection) ? '<span class="chip g">' + esc(colName(d.collection)) + '</span>' : "") + '<span class="chip n">' + (d.pages ? plural(d.pages, "page") + " · " : "") + fmtSize(d.size) + "</span></div></div></article>";
  }
  async function vBrowse() {
    await kpis();
    var all = await API.listDocuments({ sort: S.sort }), types = {}, years = {};
    all.forEach(function (d) { types[d.type] = 1; if (d.year) years[d.year] = 1; });
    var docs = await API.listDocuments({ q: S.q, collection: S.collection, type: S.type, year: S.year, sort: S.sort });
    var side = '<aside class="side"><h4>Collections</h4><button class="col' + (!S.collection ? " on" : "") + '" data-col="">All documents <i>' + all.length + "</i></button>" +
      COLS.map(function (c) { return '<button class="col' + (S.collection === c.id ? " on" : "") + '" data-col="' + c.id + '">' + esc(c.name) + " <i>" + c.count + "</i></button>"; }).join("") + (S.collection ? '<button class="btn line sm" data-askcol="' + S.collection + '" style="margin:8px 0 0;width:100%;justify-content:center">Ask this collection</button>' : "") +
      '<h4 style="margin-top:14px">Type</h4><select id="fType"><option value="">All types</option>' + Object.keys(types).sort().map(function (t) { return "<option" + (S.type === t ? " selected" : "") + ">" + esc(t) + "</option>"; }).join("") + '</select><h4>Year</h4><select id="fYear"><option value="">Any year</option>' + Object.keys(years).sort().reverse().map(function (y) { return "<option" + (S.year === y ? " selected" : "") + ">" + y + "</option>"; }).join("") + "</select></aside>";
    var bar = '<div class="bar"><span class="n">' + plural(docs.length, "document") + (S.q ? " for &ldquo;" + esc(S.q) + "&rdquo;" : "") + '</span><div class="sp"><select id="fSort"><option value="newest"' + (S.sort === "newest" ? " selected" : "") + '>Newest added</option><option value="year"' + (S.sort === "year" ? " selected" : "") + '>Publication year</option><option value="title"' + (S.sort === "title" ? " selected" : "") + '>Title A to Z</option><option value="downloads"' + (S.sort === "downloads" ? " selected" : "") + '>Most downloaded</option></select><div class="seg"><button data-layout="grid" class="' + (S.layout === "grid" ? "on" : "") + '">Grid</button><button data-layout="list" class="' + (S.layout === "list" ? "on" : "") + '">List</button></div></div></div>';
    var body = docs.length ? '<div class="' + (S.layout === "list" ? "list" : "grid") + '">' + docs.map(cardHtml).join("") + "</div>" : '<div class="empty"><b>No documents match.</b><br>Try another search, or <a href="#suggest" style="color:var(--accent);font-weight:600">suggest a paper</a> you would like to see.</div>';
    app.innerHTML = '<div class="layout">' + side + "<section>" + bar + body + "</section></div>";
    hydrateThumbs();
  }
  async function openDoc(id, page) {
    var d = await API.getDocument(id); if (!d) { toast("That document is not available."); return; }
    var url = await API.getFileURL(id, false), pg = page ? "#page=" + page : "";
    modal('<h3>' + esc(d.title) + '</h3><div class="meta" style="margin-bottom:10px">' + esc([(d.authors || []).join("; ") || d.org, d.year, d.period ? "covers " + d.period : ""].filter(Boolean).join(" · ")) + '</div><div class="chips" style="padding:0 0 8px"><span class="chip">' + esc(d.type) + "</span>" + (colName(d.collection) ? '<span class="chip g">' + esc(colName(d.collection)) + "</span>" : "") + (d.status !== "approved" ? '<span class="chip warn">' + esc(d.status) + "</span>" : "") + "</div>" +
      (d.abstract ? '<p style="color:var(--ink-2);margin:8px 0">' + esc(d.abstract) + "</p>" : "") +
      '<dl class="dl"><dt>Organisation</dt><dd>' + esc(d.org || "n/a") + "</dd><dt>File</dt><dd>" + esc(d.fileName) + " · " + fmtSize(d.size) + (d.pages ? " · " + plural(d.pages, "page") : "") + "</dd>" + (d.doi ? "<dt>DOI</dt><dd>" + esc(d.doi) + "</dd>" : "") + (d.url ? '<dt>Source link</dt><dd><a href="' + esc(d.url) + '" target="_blank" rel="noopener" style="color:var(--accent)">' + esc(d.url) + "</a></dd>" : "") + ((d.keywords || []).length ? "<dt>Keywords</dt><dd>" + esc(d.keywords.join(", ")) + "</dd>" : "") + "<dt>Added</dt><dd>" + fmtDate(d.approvedAt || d.submittedAt) + " · " + plural(d.downloads || 0, "download") + "</dd></dl>" +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin:8px 0 6px">' + (url ? '<button class="btn" data-download="' + d.id + '">Download PDF</button><a class="btn line" href="' + url + '" target="_blank" rel="noopener">Open in new tab</a>' : '<span class="chip n">No file in this demo record</span>') + '<button class="btn line" data-cite="' + d.id + '">Copy citation</button>' + (d.indexed ? '<button class="btn line" data-askdoc="' + d.id + '">Ask about this document</button>' : "") + '</div>' +
      (page ? '<p class="meta">Showing page ' + page + " of the PDF.</p>" : "") + (url ? '<iframe class="prev" src="' + url + pg + '" title="PDF preview"></iframe>' : "") +
      '<p class="meta" style="margin-top:10px">' + (d.indexed ? "Searchable by merSIA: yes, " + plural(d.passages || 0, "passage") + ". Answers cite this document and page." : "Not searchable by merSIA yet.") + "</p>", true);
  }

  /* ---------- contribute ---------- */
  var PENDING = null;
  function metaForm(p) {
    p = p || {};
    return '<div class="f"><label>Title *</label><input id="m-title" value="' + esc(p.title) + '" maxlength="240"></div><div class="f"><label>Authors (separate with semicolons)</label><input id="m-auth" value="' + esc((p.authors || []).join("; ")) + '"></div>' +
      '<div class="row4"><div class="f"><label>Year</label><input id="m-year" value="' + esc(p.year) + '" maxlength="4" placeholder="2026"></div><div class="f"><label>Period covered</label><input id="m-period" value="' + esc(p.period || "") + '" maxlength="20" placeholder="2024/25"></div><div class="f"><label>Type</label><select id="m-type">' + typeOptions(p.type || "Report") + '</select></div><div class="f"><label>Collection</label><select id="m-col">' + colOptions(p.collection || "", "Choose") + "</select></div></div>" +
      '<div class="row2"><div class="f"><label>Organisation</label><input id="m-org" value="' + esc(p.org) + '"></div><div class="f"><label>DOI or source link</label><input id="m-doi" value="' + esc(p.doi || p.url) + '" placeholder="10.xxxx or https://"></div></div>' +
      '<div class="f"><label>Short abstract</label><textarea id="m-abs" maxlength="1500">' + esc(p.abstract) + '</textarea></div><div class="f"><label>Keywords (comma separated)</label><input id="m-kw" value="' + esc((p.keywords || []).join(", ")) + '"></div>';
  }
  function readMeta() {
    var doi = $("#m-doi").value.trim(), isUrl = /^https?:/i.test(doi);
    return { title: $("#m-title").value, authors: $("#m-auth").value.split(";"), year: $("#m-year").value.trim(), period: $("#m-period").value.trim(), type: $("#m-type").value, collection: $("#m-col").value, org: $("#m-org").value, doi: isUrl ? "" : doi, url: isUrl ? doi : "", abstract: $("#m-abs").value, keywords: $("#m-kw").value.split(",") };
  }
  async function pickFile(file, target) {
    if (!file) return;
    if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") { toast("Only PDF files are accepted."); return null; }
    if (file.size > 25 * 1024 * 1024) { toast("That file is over 25 MB."); return null; }
    var info = await readPdf(file, false) || {};
    return { file: file, pages: info.pages || 0, title: (info.title || file.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ")).trim(), author: info.author || "" };
  }
  async function vContribute() {
    if (!signedIn()) { app.innerHTML = '<div class="empty"><b>Sign in to contribute</b><br>Researchers and learners sign in to upload PDFs. An admin reviews every submission before it appears in the library.<br><br><button class="btn" id="needSign">Sign in</button></div>'; return; }
    var mine = subs(), status = [];
    if (mine.length) { try { status = await API.mine(mine.map(function (s) { return { id: s.id, token: s.token }; })); } catch (e) {} }
    var by = {}; status.forEach(function (x) { by[x.id] = x; });
    var lbl = { pending: ["With the admins", "warn"], approved: ["Published", "ok"], rejected: ["Not accepted", "bad"], gone: ["Removed", "n"] };
    var mineHtml = mine.length ? mine.map(function (s) {
      var x = by[s.id] || { status: "gone" }, l = lbl[x.status] || lbl.gone;
      return '<div class="item"><span class="chip ' + l[1] + '">' + l[0] + "</span><h3 style=\"margin-top:6px\">" + esc(s.title) + '</h3><div class="meta">Submitted ' + fmtDate(s.ts) + (x.status === "rejected" ? " · Reason: " + esc(x.reason || "none given") : "") + '</div><div class="acts">' + (x.status === "pending" ? '<button class="btn ghost sm" data-withdraw="' + s.id + '">Withdraw</button>' : '<button class="btn ghost sm" data-dismiss="' + s.id + '">Remove from list</button>') + "</div></div>";
    }).join("") : '<div class="meta">You have not submitted anything yet.</div>';
    app.innerHTML = '<div class="two"><div class="panel"><h2>Contribute a PDF</h2><p class="lead">Researchers and learners can add documents they have curated. An admin reviews every submission before it joins the repository.</p>' +
      '<div class="drop" id="drop"><b>Drop a PDF here, or click to choose</b><span>PDF only, up to 25 MB</span><input id="file" type="file" accept="application/pdf,.pdf" hidden></div><div id="fileInfo"></div><div id="form" style="display:none">' + metaForm({}) +
      '<div class="row2"><div class="f"><label>Your name *</label><input id="s-name" value="' + esc(API.session().name) + '"></div><div class="f"><label>Your organisation</label><input id="s-org"></div></div><div class="f"><label>Email (so the admin can reach you)</label><input id="s-mail" type="email" value="' + esc(API.session().email) + '"></div><div class="f"><label>Note to the admin</label><textarea id="s-note" maxlength="500" placeholder="Why this belongs in the repository"></textarea></div>' +
      '<label class="chk"><input type="checkbox" id="s-rights"><span>I have the right to share this document, or it is publicly available.</span></label><button class="btn" id="submitDoc">Submit for review</button></div></div>' +
      '<div class="panel"><h2 style="font-size:20px">My submissions</h2><p class="lead" style="margin-bottom:12px">Stored on this device. Check back to see the admin decision.</p>' + mineHtml + "</div></div>";
    var drop = $("#drop"), inp = $("#file");
    drop.onclick = function () { inp.click(); };
    ["dragover", "dragenter"].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add("over"); }); });
    ["dragleave", "drop"].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove("over"); }); });
    drop.addEventListener("drop", function (e) { handleFile(e.dataTransfer.files[0]); });
    inp.onchange = function () { handleFile(inp.files[0]); };
  }
  async function handleFile(f) {
    var p = await pickFile(f); if (!p) return; PENDING = p;
    $("#fileInfo").innerHTML = '<div class="file">' + ICON.replace("<svg", '<svg width="22" height="22"') + "<div><b>" + esc(p.file.name) + "</b><br><span class=\"meta\">" + fmtSize(p.file.size) + (p.pages ? " · " + plural(p.pages, "page") : "") + "</span></div></div>";
    $("#form").style.display = ""; $("#m-title").value = p.title; if (p.author) $("#m-auth").value = p.author;
  }
  async function submitDoc() {
    if (!PENDING) return toast("Choose a PDF first.");
    var m = readMeta(), name = $("#s-name").value.trim();
    if (!m.title.trim()) return toast("Add a title.");
    if (!name) return toast("Add your name.");
    if (!$("#s-rights").checked) return toast("Please confirm you may share this document.");
    m.pages = PENDING.pages; m.submitter = name; m.submitterOrg = $("#s-org").value; m.submitterEmail = $("#s-mail").value; m.note = $("#s-note").value; m.rightsConfirmed = true;
    try {
      var r = await API.createDocument(PENDING.file, m); var a = subs(); a.unshift({ id: r.id, token: r.token, title: m.title, ts: Date.now() }); putSubs(a); PENDING = null;
      toast("Submitted. An admin will review it."); await vContribute();
    } catch (e) { toast(e.code === "pdf_only" ? "Only PDF files are accepted." : e.code === "too_big" ? "That file is over 25 MB." : "That did not go through. Please try again."); }
  }

  /* ---------- suggest ---------- */
  async function vSuggest() {
    var list = await API.listSuggestions(), voted = votes();
    var lbl = { open: ["Open", "n"], sourcing: ["Being sourced", "warn"], fulfilled: ["Now in the repository", "ok"], declined: ["Declined", "bad"] };
    var rows = list.length ? list.map(function (s) {
      var l = lbl[s.status] || lbl.open, done = voted.indexOf(s.id) > -1;
      return '<div class="sug"><button class="vote' + (done ? " done" : "") + '" data-vote="' + s.id + '" ' + (done ? "disabled" : "") + ">" + (s.votes || 0) + "<small>" + (done ? "voted" : "+1") + '</small></button><div style="flex:1"><span class="chip ' + l[1] + '">' + l[0] + "</span> " + (colName(s.collection) ? '<span class="chip g">' + esc(colName(s.collection)) + "</span>" : "") + '<h3 style="font-family:var(--serif);font-size:17px;margin-top:6px">' + esc(s.title) + "</h3>" + (s.why ? '<div class="meta">' + esc(s.why) + "</div>" : "") + (s.link ? '<div class="meta"><a href="' + esc(s.link) + '" target="_blank" rel="noopener" style="color:var(--accent)">' + esc(s.link) + "</a></div>" : "") + (s.note ? '<div class="meta">Admin note: ' + esc(s.note) + "</div>" : "") + (s.linkedDoc ? '<div style="margin-top:6px"><button class="btn line sm" data-open="' + s.linkedDoc + '">Open the document</button></div>' : "") + "</div></div>";
    }).join("") : '<div class="empty">No suggestions yet. Be the first.</div>';
    var form = !signedIn() ? '<div class="empty" style="margin-top:6px"><b>Sign in to suggest a paper</b><br>Anyone can read the requests. Signing in keeps votes fair.<br><br><button class="btn" id="needSign">Sign in</button></div>' : null;
    app.innerHTML = '<div class="two"><div class="panel"><h2>Suggest a paper</h2>' + (form ? "" : '<p class="lead">Is something missing? Tell the admins what you would like to see. They source it, or ask the author to upload it. Vote for suggestions you also need.</p>' +
      '<div class="f"><label>Title or topic *</label><input id="g-title" maxlength="240"></div><div class="f"><label>Link or DOI (if you have one)</label><input id="g-link"></div><div class="f"><label>Why it matters for the sector</label><textarea id="g-why" maxlength="600"></textarea></div><div class="row2"><div class="f"><label>Collection</label><select id="g-col">' + colOptions("", "Not sure") + '</select></div><div class="f"><label>Your name (optional)</label><input id="g-by" value="' + esc(API.session().name) + '"></div></div><button class="btn" id="sendSug">Send suggestion</button>') + (form || "") + '</div>' +
      '<div><h2 style="font-family:var(--serif);font-size:20px;margin-bottom:10px">What others have asked for</h2>' + rows + "</div></div>";
  }

  /* ---------- admin ---------- */
  function signInModal(tab) {
    if (LIVE) { modal('<h3>Sign in</h3><p class="meta" style="margin:6px 0 12px">We email you a sign-in link. No password. Admins and contributors use the same form.</p><div class="f"><label>Your name (first time only)</label><input id="c-name"></div><div class="f"><label>Email</label><input id="c-mail" type="email"></div><button class="btn" id="doSignin">Email me a link</button>'); setTimeout(function () { var n = $("#c-name"); if (n) n.focus(); }, 30); return; }
    tab = tab || "contributor";
    modal('<h3>Sign in</h3><div class="sub-tabs" style="margin-top:10px"><button data-sitab="contributor" class="' + (tab === "contributor" ? "on" : "") + '">Contributor</button><button data-sitab="admin" class="' + (tab === "admin" ? "on" : "") + '">Admin</button></div>' +
      (tab === "admin" ? '<p class="meta" style="margin-bottom:12px">Admins review submissions and manage the repository. Demo code: <b>demo</b>. Real admin accounts arrive with the backend.</p><div class="f"><label>Your name</label><input id="a-name"></div><div class="f"><label>Admin code</label><input id="a-code" type="password"></div><button class="btn" id="doLogin">Sign in as admin</button>' :
      '<p class="meta" style="margin-bottom:12px">Contributors can upload PDFs for review and suggest papers. Browsing and Ask need no sign in. Demo: any name and email.</p><div class="f"><label>Your name</label><input id="c-name"></div><div class="f"><label>Email</label><input id="c-mail" type="email"></div><button class="btn" id="doSignin">Sign in</button>'));
    setTimeout(function () { var n = $("#a-name") || $("#c-name"); if (n) n.focus(); }, 30);
  }
  async function vAdmin() {
    if (!isAdmin()) { app.innerHTML = '<div class="empty"><b>Admins only</b><br>Sign in to review submissions and manage the repository.<br><br><button class="btn" id="openLogin">Admin sign in</button></div>'; return; }
    var st = await API.stats();
    var tabs = [["queue", "Review queue" + (st.pending ? "<b>" + st.pending + "</b>" : "")], ["published", "Published"], ["upload", "Upload PDFs"], ["collections", "Collections"], ["suggestions", "Suggestions" + (st.suggestions ? "<b>" + st.suggestions + "</b>" : "")], ["activity", "Activity"]];
    var head = '<div class="panel"><div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap"><h2 style="margin:0">Admin console</h2><span class="meta">Signed in as ' + esc(API.session().name) + '</span><button class="btn ghost sm" id="logout" style="margin-left:auto">Sign out</button></div>' +
      '<div class="stats" style="margin-top:16px"><div class="stat"><b>' + st.published + "</b><span>Published</span></div><div class=\"stat\"><b>" + st.pending + "</b><span>Awaiting review</span></div><div class=\"stat\"><b>" + st.suggestions + "</b><span>Open suggestions</span></div><div class=\"stat\"><b>" + st.passages + "</b><span>Searchable passages</span></div></div>" +
      '<div class="sub-tabs">' + tabs.map(function (t) { return '<button data-atab="' + t[0] + '" class="' + (S.adminTab === t[0] ? "on" : "") + '">' + t[1] + "</button>"; }).join("") + '</div><div id="atab"></div></div>';
    app.innerHTML = head;
    await { queue: aQueue, published: aPublished, upload: aUpload, collections: aCollections, suggestions: aSuggestions, activity: aActivity }[S.adminTab]();
  }
  async function aQueue() {
    var q = (await API.listDocuments({ status: "pending" })).concat(await API.listDocuments({ status: "rejected" })), box = $("#atab");
    q.sort(function (a, b) { return (a.status === "pending" ? 0 : 1) - (b.status === "pending" ? 0 : 1) || b.submittedAt - a.submittedAt; });
    box.innerHTML = q.length ? q.map(function (d) {
      var rej = d.status === "rejected";
      return '<div class="item" data-id="' + d.id + '"><div class="chips" style="padding:0 0 6px"><span class="chip ' + (rej ? "bad" : "warn") + '">' + (rej ? "Rejected" : "Pending") + "</span>" + (rej ? "" : '<span class="chip n">Not searchable until approved</span>') + (d.duplicateOf ? '<span class="chip bad">Possible duplicate</span>' : "") + (d.rightsConfirmed ? '<span class="chip ok">Rights confirmed</span>' : '<span class="chip warn">Rights not confirmed</span>') + (colName(d.collection) ? '<span class="chip g">' + esc(colName(d.collection)) + "</span>" : "") + "</div><h3>" + esc(d.title) + '</h3><div class="meta">' + esc([(d.authors || []).join("; "), d.year, d.type].filter(Boolean).join(" · ")) + '</div><div class="meta">From ' + esc(d.submitter || "unknown") + (d.submitterOrg ? " (" + esc(d.submitterOrg) + ")" : "") + (d.submitterEmail ? " · " + esc(d.submitterEmail) : "") + " · " + fmtDate(d.submittedAt) + " · " + esc(d.fileName) + " · " + fmtSize(d.size) + (d.pages ? " · " + plural(d.pages, "page") : "") + "</div>" + (d.note ? '<div class="meta">Note: ' + esc(d.note) + "</div>" : "") + (rej && d.reason ? '<div class="meta">Reason given: ' + esc(d.reason) + "</div>" : "") +
        '<div class="acts"><button class="btn good sm" data-act="approve" data-id="' + d.id + '">Approve</button><button class="btn line sm" data-act="editapprove" data-id="' + d.id + '">Edit and approve</button><button class="btn line sm" data-act="preview" data-id="' + d.id + '">Preview PDF</button>' + (rej ? "" : '<input id="rj-' + d.id + '" placeholder="Reason, if rejecting" maxlength="200"><button class="btn bad sm" data-act="reject" data-id="' + d.id + '">Reject</button>') + '<button class="btn ghost sm" data-act="remove" data-id="' + d.id + '">Delete</button></div><div class="pv"></div></div>';
    }).join("") : '<div class="empty">Nothing waiting. New submissions appear here.</div>';
  }
  async function aPublished() {
    var ds = await API.listDocuments({ status: "approved" }), box = $("#atab");
    box.innerHTML = ds.length ? '<table><thead><tr><th>Title</th><th>Collection</th><th>Year</th><th>merSIA index</th><th></th></tr></thead><tbody>' + ds.map(function (d) {
      return "<tr><td><b>" + esc(d.title) + '</b><div class="meta">' + esc(d.type) + " · " + fmtSize(d.size) + " · " + plural(d.downloads || 0, "download") + "</div></td><td>" + esc(colName(d.collection) || "None") + "</td><td>" + esc(d.year) + "</td><td>" + (d.indexed ? '<span class="chip ok">Indexed · ' + plural(d.passages || 0, "passage") + "</span>" : '<span class="chip warn">Not indexed</span>') + '</td><td style="white-space:nowrap"><button class="btn line sm" data-act="reindex" data-id="' + d.id + '">Re-index</button> <button class="btn line sm" data-act="edit" data-id="' + d.id + '">Edit</button> <button class="btn ghost sm" data-act="unpublish" data-id="' + d.id + '">Unpublish</button> <button class="btn ghost sm" data-act="remove" data-id="' + d.id + '">Delete</button></td></tr>';
    }).join("") + "</tbody></table>" : '<div class="empty">Nothing published yet.</div>';
  }
  var UPL = [];
  async function aUpload() {
    $("#atab").innerHTML = '<p class="meta" style="margin-bottom:12px">Add PDFs straight to the repository. They are published immediately. Check each title, collection and year first.</p><div class="drop" id="adrop"><b>Drop PDFs here, or click to choose</b><span>You can add several at once. 25 MB each.</span><input id="afile" type="file" accept="application/pdf,.pdf" multiple hidden></div><div id="ulist"></div>';
    var drop = $("#adrop"), inp = $("#afile");
    drop.onclick = function () { inp.click(); };
    ["dragover", "dragenter"].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add("over"); }); });
    ["dragleave", "drop"].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove("over"); }); });
    drop.addEventListener("drop", function (e) { addUpl(e.dataTransfer.files); }); inp.onchange = function () { addUpl(inp.files); };
    drawUpl();
  }
  async function addUpl(files) { for (var i = 0; i < files.length; i++) { var p = await pickFile(files[i]); if (p) UPL.push(p); } drawUpl(); }
  function drawUpl() {
    var el = $("#ulist"); if (!el) return;
    el.innerHTML = UPL.map(function (u, i) {
      return '<div class="upl" data-i="' + i + '"><input class="u-title" value="' + esc(u.title) + '"><input class="u-org" placeholder="Organisation" value="' + esc(u.org || "") + '"><input class="u-year" placeholder="Year" maxlength="4" value="' + esc(u.year || "") + '"><select class="u-col">' + colOptions(u.collection || "", "Collection") + '</select><button class="btn ghost sm" data-rmupl="' + i + '">Remove</button><small>' + esc(u.file.name) + " · " + fmtSize(u.file.size) + (u.pages ? " · " + plural(u.pages, "page") : "") + "</small></div>";
    }).join("") + (UPL.length ? '<button class="btn" id="pubAll" style="margin-top:8px">Publish ' + plural(UPL.length, "document") + "</button>" : "");
  }
  async function aCollections() {
    $("#atab").innerHTML = '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px"><input id="nc-name" placeholder="New collection name" style="border:1.5px solid var(--line);border-radius:10px;padding:10px 12px;font:inherit;min-width:240px"><input id="nc-desc" placeholder="Short description" style="border:1.5px solid var(--line);border-radius:10px;padding:10px 12px;font:inherit;flex:1;min-width:220px"><button class="btn" id="addCol">Add collection</button></div>' +
      COLS.map(function (c) { return '<div class="item"><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><div style="flex:1;min-width:200px"><h3>' + esc(c.name) + '</h3><div class="meta">' + esc(c.description) + " · " + plural(c.count, "published document") + '</div></div><button class="btn line sm" data-colact="rename" data-id="' + c.id + '">Rename</button><button class="btn bad sm" data-colact="delete" data-id="' + c.id + '">Delete</button></div></div>'; }).join("");
  }
  async function aSuggestions() {
    var list = await API.listSuggestions(), pub = await API.listDocuments({ status: "approved" });
    $("#atab").innerHTML = list.length ? list.map(function (s) {
      return '<div class="item"><div class="chips" style="padding:0 0 6px"><span class="chip">' + (s.votes || 0) + ' votes</span><span class="chip ' + ({ open: "n", sourcing: "warn", fulfilled: "ok", declined: "bad" }[s.status] || "n") + '">' + esc(s.status) + "</span>" + (colName(s.collection) ? '<span class="chip g">' + esc(colName(s.collection)) + "</span>" : "") + "</div><h3>" + esc(s.title) + "</h3>" + (s.why ? '<div class="meta">' + esc(s.why) + "</div>" : "") + (s.link ? '<div class="meta">' + esc(s.link) + "</div>" : "") + '<div class="meta">Suggested by ' + esc(s.by || "someone") + " · " + fmtDate(s.createdAt) + '</div><div class="acts"><button class="btn line sm" data-sact="sourcing" data-id="' + s.id + '">Mark as being sourced</button><select id="lk-' + s.id + '" style="border:1.5px solid var(--line);border-radius:8px;padding:7px"><option value="">Link a published document</option>' + pub.map(function (d) { return '<option value="' + d.id + '">' + esc(d.title.slice(0, 60)) + "</option>"; }).join("") + '</select><button class="btn good sm" data-sact="fulfilled" data-id="' + s.id + '">Mark fulfilled</button><button class="btn bad sm" data-sact="declined" data-id="' + s.id + '">Decline</button><button class="btn ghost sm" data-sact="delete" data-id="' + s.id + '">Delete</button></div></div>';
    }).join("") : '<div class="empty">No suggestions.</div>';
  }
  async function aActivity() {
    var l = await API.activity(60);
    $("#atab").innerHTML = l.length ? "<table><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Item</th></tr></thead><tbody>" + l.map(function (x) { return "<tr><td>" + new Date(x.ts).toLocaleString("en-ZA", { dateStyle: "medium", timeStyle: "short" }) + "</td><td>" + esc(x.who) + "</td><td>" + esc(x.action.replace(/_/g, " ")) + "</td><td>" + esc(x.title || x.detail || "") + (x.title && x.detail ? '<div class="meta">' + esc(x.detail) + "</div>" : "") + "</td></tr>"; }).join("") + "</tbody></table>" : '<div class="empty">No activity yet.</div>';
  }
  async function docAct(act, id) {
    try {
      if (act === "preview") { var item = $('.item[data-id="' + id + '"] .pv'); if (item.innerHTML) { item.innerHTML = ""; return; } var u = await API.getFileURL(id, false); item.innerHTML = u ? '<iframe class="prev" src="' + u + '"></iframe>' : '<div class="meta" style="margin-top:8px">No file stored for this demo record.</div>'; return; }
      if (act === "approve") { toast("Approving and indexing..."); await API.approve(id); toast("Approved, published and indexed for merSIA."); }
      else if (act === "reindex") { var rr = await API.reindex(id); toast(rr.ok ? "Re-indexed: " + plural(rr.passages, "passage") + "." : "Could not read text from this PDF."); }
      else if (act === "reject") { var i = $("#rj-" + id); await API.reject(id, i ? i.value : ""); toast("Rejected."); }
      else if (act === "unpublish") { await API.unpublish(id); toast("Moved back to the review queue."); }
      else if (act === "remove") { if (!(await ask("Delete document", "Delete this document and its file permanently?", { ok: "Delete", danger: 1 }))) return; await API.removeDocument(id); toast("Deleted."); }
      else if (act === "edit" || act === "editapprove") {
        var d = await API.getDocument(id);
        modal("<h3>" + (act === "edit" ? "Edit details" : "Edit and approve") + "</h3><p class=\"meta\" style=\"margin-bottom:12px\">Correct the details before this goes live.</p>" + metaForm(d) + '<button class="btn" id="saveMeta" data-id="' + id + '" data-approve="' + (act === "editapprove" ? 1 : 0) + '">' + (act === "edit" ? "Save details" : "Approve") + "</button>"); return;
      }
      await vAdmin();
    } catch (e) { toast(e.code === "forbidden" ? "Sign in as an admin first." : "That did not go through. Please try again."); }
  }

  /* ---------- ask (retrieval over approved PDFs) ---------- */
  var EXAMPLES = ["What do employers say about artisan shortages?", "Why is apprenticeship placement difficult?", "How is technology changing the skills employers need?", "What does the policy note suggest about funding?"];
  function scopeObj() { var v = S.scope || "all"; return v === "all" ? { type: "all" } : v.charAt(0) === "c" ? { type: "collection", id: v.slice(2) } : { type: "doc", id: v.slice(2) }; }
  async function scopeLabel() { var sc = scopeObj(); if (sc.type === "all") return "All approved documents"; if (sc.type === "collection") return colName(sc.id) || "Collection"; var d = await API.getDocument(sc.id); return d ? d.title : "One document"; }
  function notes() { try { return JSON.parse(localStorage.getItem("mersia_repo_notes") || "[]"); } catch (e) { return []; } }
  function putNotes(a) { try { localStorage.setItem("mersia_repo_notes", JSON.stringify(a.slice(0, 80))); } catch (e) {} }
  function mark(text, terms) {
    var out = esc(text);
    terms.forEach(function (t) { var r = t.replace(/[^a-z0-9]/g, ""); if (r) out = out.replace(new RegExp("\\b(" + r + "[a-z]*)", "gi"), "<mark>$1</mark>"); });
    return out;
  }
  function bestSentence(text, terms) {
    var ss = window.RepoIndexer.sentences(text), best = ss[0], bs = -1;
    ss.forEach(function (s) { var tk = window.RepoIndexer.terms(s), sc = terms.filter(function (t) { return tk.indexOf(t) > -1; }).length; if (sc > bs) { bs = sc; best = s; } });
    return best;
  }
  async function runAsk(q) {
    q = String(q || "").trim(); if (!q) return toast("Type a question first.");
    if (S.view !== "ask") { S.view = "ask"; location.hash = ""; }
    var res = await API.search(q, scopeObj(), 6), hits = res.hits, lab = await scopeLabel();
    var seen = {}, used = [];
    hits.forEach(function (h) { var k = h.doc.id + ":" + h.page; if (!seen[k] && used.length < 3) { seen[k] = 1; used.push(h); } });
    var weak = !hits.length || hits[0].ratio < 0.34;
    var sources = hits.map(function (h, i) { return { n: i + 1, docId: h.doc.id, title: h.doc.title, collection: colName(h.doc.collection), page: h.page, text: h.text, score: h.score }; });
    var answer = weak ? [] : used.map(function (h) { return { n: hits.indexOf(h) + 1, sentence: bestSentence(h.text, res.terms) }; });
    S.thread.unshift({ q: q, scope: lab, terms: res.terms, searched: res.searched, answer: answer, sources: sources, weak: weak, none: !hits.length, ts: Date.now() });
    S.thread = S.thread.slice(0, 12); await render();
  }
  function noteText(n) { return n.q + "\n\n" + n.answer.map(function (a) { return a.sentence + " [" + a.n + "]"; }).join(" ") + "\n\nSources\n" + n.cites.map(function (c) { return "[" + c.n + "] " + c.title + ", page " + c.page; }).join("\n") + (n.text ? "\n\nMy note: " + n.text : ""); }
  async function copyText(t) { try { await navigator.clipboard.writeText(t); toast("Copied."); } catch (e) { toast("Copy is blocked here. Select the text instead."); } }
  function usedSources(t) { return t.sources.filter(function (s) { return t.answer.some(function (a) { return a.n === s.n; }); }); }
  function copyAnswer(i) { var t = S.thread[i]; if (!t) return; copyText(noteText({ q: t.q, answer: t.answer, cites: usedSources(t), text: "" })); }
  function saveNote(i) {
    var t = S.thread[i]; if (!t || !t.answer.length) return toast("Only cited answers can be saved.");
    var a = notes();
    a.unshift({ id: "n" + Date.now().toString(36), q: t.q, answer: t.answer, cites: usedSources(t).map(function (s) { return { n: s.n, docId: s.docId, title: s.title, page: s.page, text: s.text }; }), text: "", ts: Date.now() });
    putNotes(a); toast("Saved to Notes.");
  }
  async function vAsk() {
    if (LIVE) { app.innerHTML = '<div class="panel"><h2>Ask the sector</h2><p class="lead">Ask arrives in the next phase. It will answer from the approved documents in the Library, with the page behind every claim.</p><button class="btn" id="toLib">Browse the Library</button></div>'; return; }
    var st = await API.indexStatus(), docs = await API.listDocuments({}), sc = S.scope || "all";
    var opts = '<option value="all"' + (sc === "all" ? " selected" : "") + ">All approved documents (" + st.indexed + ')</option><optgroup label="Collections">' + COLS.map(function (c) { return '<option value="c:' + c.id + '"' + (sc === "c:" + c.id ? " selected" : "") + ">" + esc(c.name) + " (" + c.count + ")</option>"; }).join("") + '</optgroup><optgroup label="Single document">' + docs.filter(function (d) { return d.indexed; }).map(function (d) { return '<option value="d:' + d.id + '"' + (sc === "d:" + d.id ? " selected" : "") + ">" + esc(d.title.slice(0, 70)) + "</option>"; }).join("") + "</optgroup>";
    var thread = S.thread.map(function (t, i) {
      var ans;
      if (t.none) ans = '<p><b>Nothing found.</b> None of the approved documents in this scope mention that. Try a wider scope or different words, or <a href="#suggest" style="color:var(--accent);font-weight:600">suggest a paper</a> to add.</p>';
      else if (t.weak) ans = "<p><b>No confident answer.</b> The closest passages are below, but they do not clearly answer the question, so merSIA will not state one.</p>";
      else ans = "<p>" + t.answer.map(function (a) { return esc(a.sentence) + ' <a class="cit" data-cit="' + i + "-" + a.n + '">[' + a.n + "]</a>"; }).join(" ") + "</p>";
      var srcs = t.sources.map(function (s) {
        return '<div class="src" id="src-' + i + "-" + s.n + '"><div class="src-h"><span class="num">' + s.n + "</span><b>" + esc(s.title) + '</b></div><div class="chips" style="padding:4px 0"><span class="chip n">Page ' + s.page + "</span>" + (s.collection ? '<span class="chip g">' + esc(s.collection) + "</span>" : "") + '</div><div class="quote">&ldquo;' + mark(s.text, t.terms) + '&rdquo;</div><div class="acts" style="margin-top:8px"><button class="btn line sm" data-doc="' + s.docId + '" data-page="' + s.page + '">Open page ' + s.page + '</button><button class="btn ghost sm" data-open="' + s.docId + '">Open in Library</button></div></div>';
      }).join("");
      return '<div class="qa"><div class="q">' + esc(t.q) + '<span class="chip n">' + esc(t.scope) + '</span></div><div class="ans"><div class="ans-h">Answer <span class="chip warn">Prototype: built only from the passages below</span></div>' + ans + (t.answer.length ? '<div class="acts"><button class="btn line sm" data-savenote="' + i + '">Save to Notes</button><button class="btn ghost sm" data-copyans="' + i + '">Copy with sources</button></div>' : "") + "</div>" + (srcs ? '<h4 class="sh">Sources (' + t.sources.length + ")</h4>" + srcs : "") + "</div>";
    }).join("");
    app.innerHTML = '<div class="panel askp"><h2>Ask the sector</h2><p class="lead">merSIA answers only from approved documents in the National Repository, and shows the page behind every claim. No citation means it cannot be verified.</p>' +
      '<div class="askbar"><label>Search in</label><select id="scopeSel">' + opts + '</select><span class="meta">' + plural(st.indexed, "document") + " · " + plural(st.passages, "passage") + ' searchable</span></div>' +
      '<form id="askForm" class="search" style="max-width:none;margin-top:10px"><input id="askQ" autocomplete="off" placeholder="Ask a question about the sector"><button class="btn" type="submit">Ask</button></form>' +
      '<div class="chips ex">' + EXAMPLES.map(function (x) { return '<button class="chip ex-b" data-ex="' + esc(x) + '" type="button">' + esc(x) + "</button>"; }).join("") + "</div></div>" +
      (S.thread.length ? '<div style="display:flex;align-items:center;margin:18px 0 4px"><h3 style="font-family:var(--serif);font-size:18px">Your questions</h3><button class="btn ghost sm" id="clearThread" style="margin-left:auto">Clear</button></div>' + thread : '<div class="empty" style="margin-top:18px"><b>Try a question above.</b><br>Answers are drawn from the approved PDFs. Admins decide what is approved, so you know where the evidence comes from.</div>');
    var q = $("#askQ"); if (q) q.focus();
  }
  async function vNotes() {
    var a = notes();
    app.innerHTML = '<div class="panel"><h2>Notes</h2><p class="lead">Answers you saved, with their sources. Add your own note under each. Stored on this device.</p>' + (a.length ? a.map(function (n) {
      return '<div class="item"><h3>' + esc(n.q) + '</h3><p style="margin:8px 0">' + n.answer.map(function (x) { return esc(x.sentence) + " [" + x.n + "]"; }).join(" ") + '</p><div class="meta">' + n.cites.map(function (c) { return "[" + c.n + '] <a class="cit" data-doc="' + c.docId + '" data-page="' + c.page + '">' + esc(c.title) + ", page " + c.page + "</a>"; }).join("<br>") + '</div><div class="f" style="margin-top:10px"><label>My note</label><textarea class="note-t" data-nid="' + n.id + '" placeholder="Add your own thoughts">' + esc(n.text || "") + '</textarea></div><div class="acts"><button class="btn line sm" data-copynote="' + n.id + '">Copy with sources</button><button class="btn ghost sm" data-delnote="' + n.id + '">Delete</button><span class="meta" style="margin-left:auto">Saved ' + fmtDate(n.ts) + "</span></div></div>";
    }).join("") : '<div class="empty">No notes yet. Save a cited answer from Ask.</div>') + "</div>";
  }

  /* ---------- events ---------- */

  document.addEventListener("click", async function (e) {
    var t = e.target, el;
    if (t.id === "scrim" || t.closest("[data-close]")) return closeModal();
    if ((el = t.closest("#tabs a[data-view]"))) { S.view = el.getAttribute("data-view"); return setView(S.view); }
    if (t.closest("#signTab")) { if (signedIn()) { API.logout(); S.view = "ask"; location.hash = ""; await render(); return toast("Signed out."); } return signInModal(); }
    if ((el = t.closest("[data-sitab]"))) return signInModal(el.getAttribute("data-sitab"));
    if (t.closest("#doSignin")) { try { var sr = await API.signIn($("#c-name").value, $("#c-mail").value); closeModal(); if (sr && sr.pending) return toast("Check your email for the sign-in link."); toast("Signed in."); return render(); } catch (x) { return toast("Add your name and a valid email."); } }
    if (t.closest("#openLogin")) return signInModal("admin");
    if (t.closest("#needSign")) return signInModal();
    if (t.closest("#toLib")) return setView("browse");
    if (t.closest("#doLogin")) { try { await API.login($("#a-code").value, $("#a-name").value); closeModal(); S.view = "admin"; location.hash = "admin"; toast("Signed in."); render(); } catch (x) { toast("That code was not accepted."); } return; }
    if (t.closest("#logout")) { API.logout(); S.view = "ask"; location.hash = ""; render(); return toast("Signed out."); }
    if (t.closest("#ask-ok")) return askDone(true);
    if (t.closest("#ask-no")) return askDone(false);
    if (t.closest("#reset")) { if (await ask("Reset demo data", "This clears everything stored in this browser and reloads the sample data.", { ok: "Reset", danger: 1 })) { await API.resetDemo(); location.reload(); } return; }
    if ((el = t.closest("[data-col]")) && S.view === "browse") { S.collection = el.getAttribute("data-col"); return render(); }
    if ((el = t.closest("[data-layout]"))) { S.layout = el.getAttribute("data-layout"); return render(); }
    if ((el = t.closest("[data-download]"))) { var id = el.getAttribute("data-download"), d = await API.getDocument(id), u = await API.getFileURL(id, true); if (u) { var a = document.createElement("a"); a.href = u; a.download = d.fileName || "document.pdf"; document.body.appendChild(a); a.click(); a.remove(); toast("Downloading."); } return; }
    if ((el = t.closest("[data-cite]"))) { var dd = await API.getDocument(el.getAttribute("data-cite")); try { await navigator.clipboard.writeText(cite(dd)); toast("Citation copied."); } catch (x) { toast(cite(dd)); } return; }
    if ((el = t.closest("[data-open]"))) { return openDoc(el.getAttribute("data-open")); }
    if ((el = t.closest("[data-askdoc]"))) { S.scope = "d:" + el.getAttribute("data-askdoc"); closeModal(); return setView("ask"); }
    if ((el = t.closest("[data-askcol]"))) { S.scope = "c:" + el.getAttribute("data-askcol"); return setView("ask"); }
    if ((el = t.closest("[data-ex]"))) { return runAsk(el.getAttribute("data-ex")); }
    if ((el = t.closest("[data-page]"))) { return openDoc(el.getAttribute("data-doc"), el.getAttribute("data-page")); }
    if ((el = t.closest("[data-cit]"))) { var tgt = document.getElementById("src-" + el.getAttribute("data-cit")); if (tgt) { tgt.scrollIntoView({ behavior: "smooth", block: "center" }); tgt.classList.add("flash"); setTimeout(function () { tgt.classList.remove("flash"); }, 1400); } return; }
    if ((el = t.closest("[data-savenote]"))) { return saveNote(Number(el.getAttribute("data-savenote"))); }
    if ((el = t.closest("[data-copyans]"))) { return copyAnswer(Number(el.getAttribute("data-copyans"))); }
    if ((el = t.closest("[data-delnote]"))) { putNotes(notes().filter(function (n) { return n.id !== el.getAttribute("data-delnote"); })); return vNotes(); }
    if ((el = t.closest("[data-copynote]"))) { var nn2 = notes().filter(function (n) { return n.id === el.getAttribute("data-copynote"); })[0]; if (nn2) copyText(noteText(nn2)); return; }
    if (t.closest("#clearThread")) { S.thread = []; return vAsk(); }
    if (t.closest("#submitDoc")) return submitDoc();
    if ((el = t.closest("[data-withdraw]"))) { var sub = subs().filter(function (s) { return s.id === el.getAttribute("data-withdraw"); })[0]; try { await API.withdraw(sub.id, sub.token); } catch (x) {} putSubs(subs().filter(function (s) { return s.id !== sub.id; })); toast("Withdrawn."); return vContribute(); }
    if ((el = t.closest("[data-dismiss]"))) { putSubs(subs().filter(function (s) { return s.id !== el.getAttribute("data-dismiss"); })); return vContribute(); }
    if (t.closest("#sendSug")) { try { await API.createSuggestion({ title: $("#g-title").value, link: $("#g-link").value, why: $("#g-why").value, collection: $("#g-col").value, by: $("#g-by").value }); toast("Thank you. The admins will see it."); } catch (x) { return toast("Add a title or topic first."); } var all = await API.listSuggestions(); var mineV = votes(); mineV.push(all.sort(function (a, b) { return b.createdAt - a.createdAt; })[0].id); try { localStorage.setItem("mersia_repo_votes", JSON.stringify(mineV)); } catch (x) {} return vSuggest(); }
    if ((el = t.closest("[data-vote]"))) { if (!signedIn()) return signInModal(); await API.vote(el.getAttribute("data-vote")); var v = votes(); v.push(el.getAttribute("data-vote")); try { localStorage.setItem("mersia_repo_votes", JSON.stringify(v)); } catch (x) {} return vSuggest(); }
    if ((el = t.closest("[data-atab]"))) { S.adminTab = el.getAttribute("data-atab"); return vAdmin(); }
    if ((el = t.closest("[data-act]"))) return docAct(el.getAttribute("data-act"), el.getAttribute("data-id"));
    if (t.closest("#saveMeta")) { var b = t.closest("#saveMeta"), m = readMeta(); try { if (b.getAttribute("data-approve") === "1") await API.approve(b.getAttribute("data-id"), m); else await API.updateDocument(b.getAttribute("data-id"), m); closeModal(); toast("Saved."); vAdmin(); } catch (x) { toast("That did not go through."); } return; }
    if ((el = t.closest("[data-rmupl]"))) { UPL.splice(Number(el.getAttribute("data-rmupl")), 1); return drawUpl(); }
    if (t.closest("#pubAll")) {
      var rows = $$(".upl"), n = 0;
      for (var i = 0; i < rows.length; i++) {
        var u = UPL[i], title = $(".u-title", rows[i]).value.trim(); if (!title) continue;
        try { await API.createDocument(u.file, { title: title, org: $(".u-org", rows[i]).value, year: $(".u-year", rows[i]).value, collection: $(".u-col", rows[i]).value, authors: u.author ? [u.author] : [], pages: u.pages }, { direct: true }); n++; } catch (x) { toast("Could not add " + u.file.name); }
      }
      UPL = []; toast(plural(n, "document") + " published."); return vAdmin();
    }
    if (t.closest("#addCol")) { try { await API.createCollection($("#nc-name").value, $("#nc-desc").value); toast("Collection added."); COLS = await API.listCollections(); return aCollections(); } catch (x) { return toast("Give the collection a name."); } }
    if ((el = t.closest("[data-colact]"))) {
      var cid = el.getAttribute("data-id"), c = COLS.filter(function (x) { return x.id === cid; })[0];
      if (el.getAttribute("data-colact") === "rename") { var nn = await ask("Rename collection", "", { input: 1, value: c.name, ok: "Save" }); if (nn) { await API.updateCollection(cid, { name: nn }); COLS = await API.listCollections(); aCollections(); } }
      else { try { await API.deleteCollection(cid); toast("Collection deleted."); COLS = await API.listCollections(); aCollections(); } catch (x) { toast(x.code === "not_empty" ? "Move or delete its documents first." : "That did not go through."); } }
      return;
    }
    if ((el = t.closest("[data-sact]"))) {
      var sid = el.getAttribute("data-id"), act = el.getAttribute("data-sact");
      try {
        if (act === "delete") await API.deleteSuggestion(sid);
        else if (act === "fulfilled") { var lk = $("#lk-" + sid).value; if (!lk) return toast("Link the published document first."); await API.updateSuggestion(sid, { status: "fulfilled", linkedDoc: lk }); }
        else if (act === "declined") { var why = await ask("Decline suggestion", "Reason (shown to users)", { input: 1, value: "", ok: "Decline", danger: 1 }); if (why === null) return; await API.updateSuggestion(sid, { status: "declined", note: why }); }
        else await API.updateSuggestion(sid, { status: act });
        toast("Updated."); aSuggestions();
      } catch (x) { toast("That did not go through."); }
      return;
    }
  });
  document.addEventListener("change", function (e) {
    if (e.target.id === "fType") { S.type = e.target.value; render(); }
    if (e.target.id === "fYear") { S.year = e.target.value; render(); }
    if (e.target.id === "fSort") { S.sort = e.target.value; render(); }
    if (e.target.id === "scopeSel") { S.scope = e.target.value; vAsk(); }
    if (e.target.classList && e.target.classList.contains("note-t")) { var nx = notes(); nx.forEach(function (n) { if (n.id === e.target.getAttribute("data-nid")) n.text = e.target.value; }); putNotes(nx); toast("Note saved."); }
  });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeModal(); if (e.key === "Enter" && e.target.id === "a-code") $("#doLogin").click(); if (e.key === "Enter" && e.target.id === "c-mail") $("#doSignin").click(); if (e.key === "Enter" && e.target.id === "ask-in") $("#ask-ok").click(); });
  document.addEventListener("submit", function (e) { if (e.target.id === "askForm") { e.preventDefault(); runAsk($("#askQ").value); } });
  $("#heroSearch").addEventListener("submit", function (e) { e.preventDefault(); S.q = $("#q").value; render(); });
  $("#q").addEventListener("input", function () { S.q = this.value; clearTimeout(S.t); S.t = setTimeout(render, 220); });
  window.addEventListener("hashchange", function () { var v = VIEWOF[location.hash.replace("#", "")] || "ask"; if (v !== S.view) { S.view = v; render(); } });

  (async function init() {
    await API.restore(); await API.seed();
    if (LIVE) { var dm = $(".demo"); if (dm) dm.style.display = "none"; if (!location.hash) S.view = "browse"; }
    S.view = VIEWOF[location.hash.replace("#", "")] || "ask";
    await render();
  })();
  window.__repo = { S: S, render: render };
})();
