/* ============================================================
   retake.js — Remediation, retake forms and the retake score rule
   Version: 1.0.0  (same file in General Science and General Biology)
   ------------------------------------------------------------
   • The FIRST attempt stays the main score record. Item Analysis,
     the TOS least learned and competency MPS always use it.
   • Retakes are kept apart (max CONFIG.MAX_RETAKES, default 2) with
     their own item results.
   • Grade score (CONFIG.RETAKE_SCORE_RULE):
       'average' (default) — like DO 15, s. 2026 Recomputed Final Grade:
                 average of the first attempt and the best retake,
                 never lower than the first attempt
       'highest' — best of all attempts
       'latest'  — last attempt
   • A retake is a PARALLEL FORM: the same number of items per
     competency and the same LOTS/HOTS as the original (same TOS),
     but the competencies the learner did not master (< 75%) get
     questions the learner has not seen yet.
   ============================================================ */
(function () {
  'use strict';

  var MASTERY = 75;
  var LOTS = { Remembering: 1, Understanding: 1, remembering: 1, understanding: 1 };

  function cfg(k, d) { try { return (typeof CONFIG !== 'undefined' && CONFIG[k] !== undefined) ? CONFIG[k] : d; } catch (e) { return d; } }
  function pass() { return Number(cfg('PASSING_PERCENT', cfg('PASSING_SCORE', 70))) || 70; }
  function maxRetakes() { return Number(cfg('MAX_RETAKES', 2)) || 2; }
  function rule() { var r = String(cfg('RETAKE_SCORE_RULE', 'average')); return /^(average|highest|latest)$/.test(r) ? r : 'average'; }
  function ts(o) { var t = Date.parse((o && (o.timestamp || o.submittedAt || o.at)) || ''); return isNaN(t) ? 0 : t; }
  function pctOf(o) {
    if (!o) return null;
    if (Number(o.total) > 0 && o.score != null) return Number(o.score) / Number(o.total) * 100;
    return o.percent != null ? Number(o.percent) : null;
  }

  /* ---------- the retake record ---------- */
  /** Attempts of a retake record, oldest first, without duplicates. */
  function attempts(rr) {
    var list = (rr && Array.isArray(rr.attempts)) ? rr.attempts.slice() : [];
    var seen = {};
    list = list.filter(function (a) {
      if (!a || typeof a !== 'object') return false;
      // one submission = one attempt, whatever copy (device, cloud, Records sheet) it came from
      var k = String(Math.floor(ts(a) / 1000)) || String(a.timestamp || '');
      if (seen[k]) { if (!seen[k].formCode && a.formCode) { Object.keys(a).forEach(function (x) { seen[k][x] = a[x]; }); } return false; }
      seen[k] = a; return true;
    });
    return list.sort(function (a, b) { return ts(a) - ts(b); });
  }

  /** Merge two retake records (union of attempts, renumbered by time). Same in Store and Code.gs. */
  function merge(a, b) {
    if (!a) return b || null;
    if (!b) return a;
    var all = attempts({ attempts: (a.attempts || []).concat(b.attempts || []) });
    // the same attempt sent twice from two devices: one per n+timestamp already; renumber
    all.forEach(function (x, i) { x.n = i + 1; });
    var out = { attempts: all };
    out.extraAllowed = Math.max(Number(a.extraAllowed) || 0, Number(b.extraAllowed) || 0);
    out.practice = (ts(a.practice) >= ts(b.practice) ? a.practice : b.practice) || undefined;
    if (!out.practice) delete out.practice;
    out.updatedAt = new Date(Math.max(ts({ timestamp: a.updatedAt }), ts({ timestamp: b.updatedAt }), all.length ? ts(all[all.length - 1]) : 0) || Date.now()).toISOString();
    return out;
  }

  /** How many retakes are still allowed. */
  function left(rr) {
    return Math.max(0, maxRetakes() + (Number(rr && rr.extraAllowed) || 0) - attempts(rr).length);
  }

  /**
   * The record to use for GRADES. first = main record, rr = retake record.
   * Keeps the first attempt's item results (for analysis) and adds:
   *   firstScore, firstPercent, retakes:[{n,score,total,percent}], gradeRule, retakeApplied.
   */
  function effective(first, rr) {
    var list = attempts(rr).filter(function (a) { return a.score != null && Number(a.total) > 0; });
    if (!first || !list.length || first.override || first.removed) return first;
    var p0 = pctOf(first);
    if (p0 == null) return first;
    var r = rule();
    var best = list.reduce(function (m, a) { return pctOf(a) > pctOf(m) ? a : m; }, list[0]);
    var last = list[list.length - 1];
    var total = Number(first.total) || Number(best.total);
    var pct;
    if (r === 'highest') pct = Math.max(p0, pctOf(best));
    else if (r === 'latest') pct = pctOf(last);
    else pct = pctOf(best) > p0 ? (p0 + pctOf(best)) / 2 : p0;
    var out = {};
    Object.keys(first).forEach(function (k) { out[k] = first[k]; });
    out.firstScore = first.score; out.firstTotal = first.total; out.firstPercent = first.percent != null ? first.percent : Math.round(p0);
    out.score = Math.round(pct / 100 * total);
    out.total = total;
    out.percent = Math.round(pct);
    out.passed = out.percent >= pass();
    out.retakes = list.map(function (a) { return { n: a.n, score: a.score, total: a.total, percent: a.percent != null ? a.percent : Math.round(pctOf(a)), timestamp: a.timestamp, source: a.source || 'online' }; });
    out.gradeRule = r;
    out.retakeApplied = out.percent !== Math.round(p0) || out.score !== Number(first.score);
    return out;
  }

  /**
   * A copy of one subject/term score map where every quiz / ST / TE entry with
   * retakes is replaced by its GRADE entry (see effective). Use it only for grades.
   * map: { quizzes:{id:entry}, st:{...}, te:{...}, retakes:{id:{attempts}} }
   */
  function gradeView(map) {
    if (!map || typeof map !== 'object' || !map.retakes) return map;
    var out = {};
    Object.keys(map).forEach(function (k) { out[k] = map[k]; });
    ['quizzes', 'st', 'te'].forEach(function (b) {
      var m = map[b];
      if (!m || typeof m !== 'object') return;
      var copy = {};
      Object.keys(m).forEach(function (id) {
        var e = m[id], rr = map.retakes[id] || map.retakes[b === 'te' ? 'te' : id];
        copy[id] = (e && typeof e === 'object' && rr) ? effective(e, rr) : e;
      });
      out[b] = copy;
    });
    return out;
  }

  /* ---------- competencies ---------- */
  /**
   * results: [{ id, comp, ok }] of ONE attempt.
   * Returns every competency with correct/total/pct, lowest first, and weak:true below mastery.
   */
  function competencyResults(results) {
    var by = {}, order = [];
    (results || []).forEach(function (r) {
      if (!r || !r.comp) return;
      if (!by[r.comp]) { by[r.comp] = { code: r.comp, correct: 0, total: 0 }; order.push(r.comp); }
      by[r.comp].total++;
      if (r.ok) by[r.comp].correct++;
    });
    return order.map(function (c) {
      var x = by[c]; x.pct = x.total ? Math.round(x.correct / x.total * 1000) / 10 : 0; x.weak = x.pct < MASTERY; return x;
    }).sort(function (a, b) { return a.pct - b.pct; });
  }

  /** Competencies to target: below 75%; if none (failed by a little), the lowest two. */
  function weakCompetencies(results) {
    var all = competencyResults(results);
    var weak = all.filter(function (x) { return x.weak; });
    if (!weak.length) weak = all.slice(0, Math.min(2, all.length));
    return weak;
  }

  /* ---------- the parallel form ---------- */
  function rng(seedStr) {
    var h = 2166136261;
    for (var i = 0; i < seedStr.length; i++) { h ^= seedStr.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    var a = h >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /**
   * Build a retake form.
   * opts:
   *   pool    — all questions of the test (bank + retake questions)
   *   baseIds — the original form (finalized / default), in order
   *   weak    — competency codes to give fresh questions
   *   seen    — { id: true } every question the learner already had (all attempts)
   *   wrong   — { id: true } questions the learner got wrong (any attempt)
   *   seed    — string (lrn|test|n) so teacher print and student online get the same form
   *   qid(q), comp(q), lots(q) — accessors (defaults: q.id, q.competency, LOTS[q.bloomLevel])
   * Returns { ids, perComp:{code:{items,fresh,lots,hots}}, fresh, total, lots, hots, weak }.
   */
  function buildForm(opts) {
    var qid = opts.qid || function (q) { return String(q.id); };
    var comp = opts.comp || function (q) { return q.competency; };
    var isLots = opts.lots || function (q) { return !!LOTS[q.bloomLevel]; };
    var seen = opts.seen || {}, wrong = opts.wrong || {};
    var weakSet = {}; (opts.weak || []).forEach(function (c) { weakSet[c] = 1; });
    var byId = {}, poolBy = {}, bankIndex = {};
    (opts.pool || []).forEach(function (q, i) {
      var id = qid(q); byId[id] = q; bankIndex[id] = i;
      (poolBy[comp(q)] = poolBy[comp(q)] || []).push(q);
    });
    var base = (opts.baseIds || []).map(String).filter(function (id) { return byId[id]; });
    var order = [], need = {}, baseBy = {};
    base.forEach(function (id) {
      var c = comp(byId[id]);
      if (!need[c]) { need[c] = { items: 0, lots: 0, hots: 0 }; order.push(c); baseBy[c] = []; }
      need[c].items++; need[c][isLots(byId[id]) ? 'lots' : 'hots']++;
      baseBy[c].push(byId[id]);
    });
    var r = rng(String(opts.seed || 'retake'));
    var shuffle = function (a) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(r() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; };

    // rank: weak competency → unseen first, then seen-but-correct, then seen-wrong (oldest base last)
    //       other competency → the original questions first (they mastered it), then unseen
    var chosen = {}, perComp = {};
    order.forEach(function (c) {
      var cands = shuffle(poolBy[c] || []);
      var score = function (q) {
        var id = qid(q);
        if (weakSet[c]) return seen[id] ? (wrong[id] ? 2 : 1) : 0;
        return baseBy[c].indexOf(q) >= 0 ? 0 : (seen[id] ? 2 : 1);
      };
      // keep the LOTS/HOTS split of the original for this competency when possible
      var L = cands.filter(isLots).sort(function (a, b) { return score(a) - score(b); });
      var H = cands.filter(function (q) { return !isLots(q); }).sort(function (a, b) { return score(a) - score(b); });
      var nL = Math.min(need[c].lots, L.length), nH = Math.min(need[c].hots, H.length);
      while (nL + nH < need[c].items && (nL < L.length || nH < H.length)) { if (nL < L.length) nL++; else nH++; }
      chosen[c] = L.slice(0, nL).concat(H.slice(0, nH));
      var fresh = chosen[c].filter(function (q) { return !seen[qid(q)]; }).length;
      perComp[c] = { items: chosen[c].length, fresh: fresh, lots: chosen[c].filter(isLots).length, hots: chosen[c].filter(function (q) { return !isLots(q); }).length, weak: !!weakSet[c] };
    });

    var ids = [];
    order.forEach(function (c) {
      chosen[c].slice().sort(function (a, b) { return bankIndex[qid(a)] - bankIndex[qid(b)]; }).forEach(function (q) { ids.push(qid(q)); });
    });
    var lots = 0, fresh = 0;
    ids.forEach(function (id) { if (isLots(byId[id])) lots++; if (!seen[id]) fresh++; });
    return { ids: ids, perComp: perComp, fresh: fresh, total: ids.length, lots: lots, hots: ids.length - lots, weak: Object.keys(weakSet) };
  }

  /**
   * The NEXT retake of a learner — the same call on the student page (online),
   * the Remediation page (print) and Paper Answers (encoding), so all three get
   * the same questions.
   * o: { pool, baseIds, first, rr, lrn, testKey, resultsOf(attempt) -> [{id, comp, ok}], qid, comp, lots }
   */
  function planRetake(o) {
    var list = attempts(o.rr);
    var n = list.length + 1;
    var last = list.length ? list[list.length - 1] : o.first;
    var weakList = weakCompetencies(o.resultsOf(last));
    var seen = {}, wrong = {};
    [o.first].concat(list).forEach(function (a) {
      if (!a) return;
      o.resultsOf(a).forEach(function (r) { seen[r.id] = true; if (!r.ok) wrong[r.id] = true; });
    });
    var form = buildForm({
      pool: o.pool, baseIds: o.baseIds, weak: weakList.map(function (x) { return x.code; }),
      seen: seen, wrong: wrong, seed: String(o.lrn) + '|' + o.testKey + '|' + n,
      qid: o.qid, comp: o.comp, lots: o.lots
    });
    return { n: n, weak: weakList.map(function (x) { return x.code; }), weakDetail: weakList, ids: form.ids,
      formCode: formCode(form.ids.concat([String(o.lrn), 'R' + n])), fresh: form.fresh, form: form };
  }

  /** Short code printed on a retake paper so the teacher can match it when encoding. */
  function formCode(ids) {
    var s = (ids || []).join(','), h = 5381;
    for (var i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
    return h.toString(36).toUpperCase().slice(-5);
  }

  window.Retake = {
    VERSION: '1.0.0',
    MASTERY: MASTERY,
    maxRetakes: maxRetakes, rule: rule, pass: pass,
    attempts: attempts, merge: merge, left: left, effective: effective, gradeView: gradeView,
    competencyResults: competencyResults, weakCompetencies: weakCompetencies,
    buildForm: buildForm, planRetake: planRetake, formCode: formCode, rng: rng
  };
})();
