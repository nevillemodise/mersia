/* merSIA National Repository: indexing (MOCK of the backend job).
 * Real version: when a document is approved, a backend job extracts text per page,
 * chunks it with page numbers and stores it for retrieval. See docs/BACKEND_SPEC.md.
 * Here it runs in the browser with pdf.js. */
(function () {
  "use strict";
  var PDFJS = null;
  async function lib() {
    if (PDFJS !== null) return PDFJS;
    try { var base = document.baseURI, m = await import(new URL("vendor/pdf.min.mjs", base).href); m.GlobalWorkerOptions.workerSrc = new URL("vendor/pdf.worker.min.mjs", base).href; PDFJS = m; } catch (e) { PDFJS = false; }
    return PDFJS;
  }
  /* Reads each page as lines, drops running headers and footers, and turns short heading lines into their own sentence. */
  async function pages(blob) {
    var l = await lib(); if (!l) return null;
    try {
      var doc = await l.getDocument({ data: await blob.arrayBuffer() }).promise, raw = [];
      for (var i = 1; i <= doc.numPages; i++) {
        var p = await doc.getPage(i), tc = await p.getTextContent(), rows = {};
        tc.items.forEach(function (it) { if (!it.str || !it.str.trim()) return; var y = Math.round(it.transform[5] / 3); (rows[y] = rows[y] || []).push({ x: it.transform[4], t: it.str }); });
        var lines = Object.keys(rows).map(Number).sort(function (a, b) { return b - a; }).map(function (y) { return rows[y].sort(function (a, b) { return a.x - b.x; }).map(function (r) { return r.t; }).join(" ").replace(/\s+/g, " ").trim(); }).filter(Boolean);
        raw.push(lines);
      }
      var norm = function (x) { return x.toLowerCase().replace(/\d+/g, "#"); }, count = {};
      raw.forEach(function (ls) { var seen = {}; ls.forEach(function (x) { var k = norm(x); if (!seen[k]) { seen[k] = 1; count[k] = (count[k] || 0) + 1; } }); });
      return raw.map(function (ls, idx) {
        if (raw.length > 1) ls = ls.filter(function (x) { return count[norm(x)] < 2 || x.length > 140; });
        var out = ls.map(function (x, k) {
          var words = x.split(" ").length, prev = ls[k - 1], next = ls[k + 1];
          var head = words < 7 && !/[.!?:;,]$/.test(x) && next && /^[A-Z]/.test(next) && (!prev || /[.!?]$/.test(prev));
          return head ? x + "." : x;
        });
        return { page: idx + 1, text: out.join(" ").replace(/\s+/g, " ").trim() };
      });
    } catch (e) { return null; }
  }
  function sentences(t) { return (t.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g) || [t]).map(function (s) { return s.trim(); }).filter(Boolean); }
  /* about 80 words per passage, never crossing a page */
  function chunk(pg) {
    var out = [], cur = [], n = 0;
    sentences(pg.text).forEach(function (s) {
      var w = s.split(/\s+/).length;
      if (n + w > 90 && cur.length) { out.push({ page: pg.page, text: cur.join(" ") }); cur = []; n = 0; }
      cur.push(s); n += w;
    });
    if (cur.length) out.push({ page: pg.page, text: cur.join(" ") });
    return out;
  }
  var STOP = "the a an and or of to in on for with is are was were be been it its this that these those as at by from how what which who when where why do does did can could should would will about into than then there their they them we you your our not no any all more most some such also have has had".split(" ");
  function stem(w) { var m = w.match(/^(.{3,}?)(ing|ed|s)$/); return m ? m[1] : w; }
  function terms(q) {
    return (String(q).toLowerCase().match(/[a-z0-9]+/g) || []).filter(function (w) { return w.length > 2 && STOP.indexOf(w) < 0; }).map(stem);
  }
  window.RepoIndexer = { pages: pages, chunk: chunk, terms: terms, sentences: sentences };
})();
