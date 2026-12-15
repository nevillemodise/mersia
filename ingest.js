/* merSIA in-browser ingestion.
   Reads PDFs on the user's own computer, cleans and splits them into page-referenced passages,
   and stores them in this browser (IndexedDB). Nothing is uploaded anywhere. */
(function () {
  "use strict";
  var CHUNK_MAX = 800, CHUNK_MIN = 50;
  var TYPE_RULES = [["sector skills", "Sector Skills Plan"], ["performance plan", "Annual Performance Plan"], ["annual report", "Annual Report"], ["research", "Research Report"], ["publication", "Publication"]];
  /* files whose name is misleading (checked against their contents) */
  var KNOWN = { "final ssp_2026-2027.pdf": { title: "Sector Skills Plan 2025/26", year: "2025" } };
  var MEMO_RE = /\b(MANCO|EXCO|FOR APPROVAL|INTERNAL USE ONLY|CONFIDENTIAL)\b/i;

  /* ---------- naming ---------- */
  function inferType(relPath) {
    var parts = relPath.split("/"), file = parts.pop().toLowerCase(), folder = parts.join("/").toLowerCase(), i;
    for (i = 0; i < TYPE_RULES.length; i++) if (folder.indexOf(TYPE_RULES[i][0]) !== -1) return TYPE_RULES[i][1];
    for (i = 0; i < TYPE_RULES.length; i++) if (file.indexOf(TYPE_RULES[i][0]) !== -1) return TYPE_RULES[i][1];
    return parts.length ? parts[parts.length - 1] : "Document";
  }
  function cleanTitle(fname) {
    var t = fname.replace(/\.pdf$/i, "").replace(/_+/g, " ");
    t = t.replace(/^\s*final\s+/i, "").replace(/[\s\-]*final\s+(research\s+)?report\s*$/i, "").replace(/[\s\-]+final\s*$/i, "");
    t = t.replace(/\bSSP\b/g, "Sector Skills Plan").replace(/\bAPP\b/g, "Annual Performance Plan");
    return t.replace(/\s+/g, " ").replace(/^[\s\-]+|[\s\-]+$/g, "");
  }
  function yearRange(fname) {
    var m = fname.match(/(20\d\d)\s*[-_ \/]\s*(20)?(\d\d)(?!\d)/);
    if (!m) return null;
    var a = +m[1], b = +(m[1].slice(0, 2) + m[3]);
    return b - a === 1 ? a + "/" + String(b).slice(2) : a + "-" + b;
  }
  function smartTitle(fname, type) {
    var r = yearRange(fname);
    return r && ["Sector Skills Plan", "Annual Performance Plan", "Annual Report"].indexOf(type) !== -1 ? type + " " + r : cleanTitle(fname);
  }
  function inferYear(fname, firstText) {
    var m = fname.match(/(20[0-3]\d)/);
    if (m) return m[1];
    var cnt = {}, now = new Date().getFullYear(), best = null;
    (firstText.match(/\b20[0-3]\d\b/g) || []).forEach(function (y) { if (+y <= now) cnt[y] = (cnt[y] || 0) + 1; });
    Object.keys(cnt).forEach(function (y) { if (best === null || cnt[y] > cnt[best]) best = y; });
    return best || "n.d.";
  }

  /* ---------- text -> blocks -> passages ---------- */
  function normKey(s) { return s.toLowerCase().replace(/\s+/g, " ").replace(/\d+/g, "#").trim(); }
  async function pageBlocks(page) {
    var tc = await page.getTextContent(), lines = [], cur = null;
    tc.items.forEach(function (it) {
      if (typeof it.str !== "string") return;
      var h = Math.abs(it.height) || Math.abs(it.transform[3]) || 10, y = it.transform[5], x = it.transform[4];
      if (cur && Math.abs(y - cur.y) <= h * 0.5) {
        var gap = x - cur.x2, needs = gap > h * 0.12 && !/\s$/.test(cur.text) && !/^\s/.test(it.str);
        cur.text += (needs ? " " : "") + it.str; cur.x2 = x + it.width; cur.h = Math.max(cur.h, h);
      } else {
        if (cur) lines.push(cur);
        cur = { text: it.str, y: y, x2: x + it.width, h: h };
      }
    });
    if (cur) lines.push(cur);
    var paras = [], p = null, prev = null;
    lines.forEach(function (ln) {
      var t = ln.text.replace(/\s+/g, " ").trim();
      if (!t) { prev = null; return; }
      var bullet = /^([\u2022\u25CF\u25AA\-\u2013]|\d{1,2}[.)])\s/.test(t);
      var newPara = !p || !prev || bullet || (prev.y - ln.y) > prev.h * 1.65 || ln.y > prev.y + prev.h * 0.5;
      if (newPara) { if (p) paras.push(p); p = t; }
      else if (/[A-Za-z]-$/.test(p) && /^[a-z]/.test(t)) p = p.slice(0, -1) + t;
      else p += " " + t;
      prev = ln;
    });
    if (p) paras.push(p);
    return paras;
  }
  function isJunk(t) {
    if (/^[ivxlcdm\d\s.\-\u2013\/|]+$/i.test(t)) return true;
    return /\.{4,}/.test(t) || /(?:\. ){4,}/.test(t);
  }
  function splitLong(t) {
    if (t.length <= CHUNK_MAX) return [t];
    var sents = t.split(/(?<=[.!?])\s+(?=[A-Z0-9(])/), parts = [], cur = "";
    sents.forEach(function (s) {
      if (cur && cur.length + s.length + 1 > CHUNK_MAX) { parts.push(cur); cur = s; } else cur = (cur + " " + s).trim();
    });
    if (cur) parts.push(cur);
    var out = [];
    parts.forEach(function (q) {
      while (q.length > CHUNK_MAX * 1.4) { var cut = q.lastIndexOf(" ", CHUNK_MAX); cut = cut > 200 ? cut : CHUNK_MAX; out.push(q.slice(0, cut)); q = q.slice(cut).trim(); }
      out.push(q);
    });
    return out;
  }
  function chunkPage(blocks) {
    var pieces = [], chunks = [], cur = "";
    blocks.forEach(function (b) { pieces = pieces.concat(splitLong(b)); });
    pieces.forEach(function (p) { if (cur && cur.length + p.length + 1 > CHUNK_MAX) { chunks.push(cur); cur = p; } else cur = (cur + " " + p).trim(); });
    if (cur) chunks.push(cur);
    return chunks.filter(function (c) { return c.length >= CHUNK_MIN; });
  }

  /* ---------- reading one PDF ---------- */
  var pdfjsP = null;
  function pdfjs() {
    if (!pdfjsP) pdfjsP = import(new URL("vendor/pdf.min.mjs", document.baseURI).href).then(function (m) {
      m.GlobalWorkerOptions.workerSrc = new URL("vendor/pdf.worker.min.mjs", document.baseURI).href; return m;
    });
    return pdfjsP;
  }
  var tick = function () { return new Promise(function (r) { setTimeout(r, 0); }); };

  async function processFile(file, opts, onProgress) {          /* browser: a File from the picker */
    var lib = await pdfjs();
    return processData(lib, new Uint8Array(await file.arrayBuffer()),
      { name: file.name, rel: file.webkitRelativePath || file.name, size: file.size, mtime: file.lastModified }, opts, onProgress);
  }
  async function processData(lib, data, info, opts, onProgress) {   /* core: works in the browser and in Node */
    var rel = info.rel || info.name, fname = info.name, warnings = [];
    var task = lib.getDocument({ data: data, isEvalSupported: false, verbosity: 0 });
    var pdf = await task.promise;
    var n = pdf.numPages, pages = [];
    for (var i = 1; i <= n; i++) {
      var pg = await pdf.getPage(i);
      pages.push(await pageBlocks(pg)); pg.cleanup();
      if (i % 3 === 0 || i === n) { onProgress && onProgress(i, n); await tick(); }
    }
    try { await task.destroy(); } catch (e) { /* already closed */ }
    var repeated = {};
    if (n >= 6) {
      var seen = {};
      pages.forEach(function (bl) { var ks = {}; bl.forEach(function (b) { if (b.length < 90) ks[normKey(b)] = 1; }); Object.keys(ks).forEach(function (k) { seen[k] = (seen[k] || 0) + 1; }); });
      Object.keys(seen).forEach(function (k) { if (seen[k] >= Math.max(4, 0.35 * n)) repeated[k] = 1; });
    }
    /* internal cover memo at the very start (e.g. an approval memo in front of a published plan) */
    var skip = 0;
    if (opts.skipMemo && pages.length && MEMO_RE.test(pages[0].join(" "))) {
      for (var j = 0; j < Math.min(6, pages.length); j++) {
        var txt = pages[j].join(" ");
        if (MEMO_RE.test(txt) || /(^|\s)Page [1-9](\s|$)/.test(txt)) skip = j + 1;
      }
      if (skip) warnings.push("Skipped the first " + skip + " page" + (skip > 1 ? "s" : "") + " (they look like an internal approval memo). They remain inside the PDF file itself.");
    }
    var chunks = [], empty = 0;
    pages.forEach(function (bl, idx) {
      if (idx < skip) return;
      var kept = bl.filter(function (b) { return !isJunk(b) && !(b.length < 90 && repeated[normKey(b)]); });
      if (kept.join("").length < 40) { empty++; return; }
      chunkPage(kept).forEach(function (c) { chunks.push([idx + 1, c]); });
    });
    if (n && empty / n > 0.3) warnings.push("Many pages have no readable text (a scan?). Those pages are not searchable without OCR.");
    var type = inferType(rel), known = KNOWN[fname.toLowerCase()];
    var head = pages.slice(0, 3).map(function (b) { return b.join(" "); }).join(" ");
    var meta = {
      id: "L" + hash(fname + "|" + info.size + "|" + info.mtime), title: (known && known.title) || smartTitle(fname, type), org: opts.org || "merSETA",
      year: (known && known.year) || inferYear(fname, head), type: type, file: fname, pages: n, passages: chunks.length, skipped: skip, added: new Date().toISOString().slice(0, 10), local: true
    };
    return { meta: meta, chunks: chunks, warnings: warnings };
  }
  function hash(s) { var h = 5381; for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }

  /* ---------- storage (IndexedDB) ---------- */
  var dbP = null;
  function db() {
    if (!dbP) dbP = new Promise(function (res, rej) {
      var r = indexedDB.open("mersia", 1);
      r.onupgradeneeded = function () { ["docs", "chunks", "files"].forEach(function (s) { r.result.createObjectStore(s, { keyPath: "id" }); }); };
      r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); };
    });
    return dbP;
  }
  async function run(stores, mode, fn) {
    var d = await db();
    return new Promise(function (res, rej) {
      var t = d.transaction(stores, mode), out = fn(t);
      t.oncomplete = function () { res(out && out.result !== undefined ? out.result : out); }; t.onerror = t.onabort = function () { rej(t.error); };
    });
  }
  async function save(meta, chunks, blob) {
    var storedFile = true;
    try { await run(["files"], "readwrite", function (t) { t.objectStore("files").put({ id: meta.id, blob: blob }); }); } catch (e) { storedFile = false; }   /* quota: keep the text anyway */
    meta.hasFile = storedFile;
    await run(["docs", "chunks"], "readwrite", function (t) { t.objectStore("docs").put(meta); t.objectStore("chunks").put({ id: meta.id, chunks: chunks }); });
  }
  async function loadLocal() {
    var docs = await run(["docs"], "readonly", function (t) { return t.objectStore("docs").getAll(); });
    var chunks = await run(["chunks"], "readonly", function (t) { return t.objectStore("chunks").getAll(); });
    var byId = {}; chunks.forEach(function (c) { byId[c.id] = c.chunks; });
    return docs.map(function (m) { return { meta: m, chunks: byId[m.id] || [] }; });
  }
  async function updateMeta(meta) { await run(["docs"], "readwrite", function (t) { t.objectStore("docs").put(meta); }); }
  async function remove(id) {
    await run(["docs", "chunks", "files"], "readwrite", function (t) { ["docs", "chunks", "files"].forEach(function (s) { t.objectStore(s).delete(id); }); });
    if (urls[id]) { URL.revokeObjectURL(urls[id]); delete urls[id]; }
  }
  async function clearAll() {
    await run(["docs", "chunks", "files"], "readwrite", function (t) { ["docs", "chunks", "files"].forEach(function (s) { t.objectStore(s).clear(); }); });
    Object.keys(urls).forEach(function (k) { URL.revokeObjectURL(urls[k]); }); urls = {};
  }
  var urls = {};
  async function blobUrl(id) {
    if (urls[id]) return urls[id];
    var rec = await run(["files"], "readonly", function (t) { return t.objectStore("files").get(id); });
    if (!rec || !rec.blob) return null;
    return (urls[id] = URL.createObjectURL(rec.blob));
  }

  /* ---------- export: a library.js for publishing ---------- */
  function exportLibrary(docs, corpus, built) {
    var used = {}, outDocs = docs.map(function (d, i) {
      var dest = d.file; if (d.local) { while (used[dest]) dest = "x-" + dest; used[dest] = 1; }
      return { id: "d" + i, title: d.title, org: d.org, year: d.year, type: d.type, file: d.file, pages: d.pages, deeplink: true,
               url: d.local ? "docs/" + encodeURIComponent(dest) : d.url, deeplink: d.local ? true : d.deeplink };
    });
    var idx = {}; docs.forEach(function (d, i) { idx[i] = i; });
    var chunks = corpus.map(function (c) { return [c.d, c.page, c.text]; });
    return "window.MERSIA_LIBRARY=" + JSON.stringify({ v: 1, built: built, docs: outDocs, chunks: chunks }) + ";";
  }

  var api = { processFile: processFile, processData: processData, save: save, loadLocal: loadLocal, updateMeta: updateMeta, remove: remove, clearAll: clearAll, blobUrl: blobUrl, exportLibrary: exportLibrary,
    _t: { inferType: inferType, cleanTitle: cleanTitle, smartTitle: smartTitle, yearRange: yearRange, inferYear: inferYear, chunkPage: chunkPage, isJunk: isJunk } };
  if (typeof window !== "undefined") window.MerSIAIngest = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;   /* Node: used by tools/index.mjs */
})();
