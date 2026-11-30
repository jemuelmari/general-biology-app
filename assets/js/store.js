/* ============================================================
   store.js — localStorage persistence with Normalization
   Version: 2.2.0  (name sanitizing, teacher tombstones, capped daily points)
   ============================================================ */

const Store = (() => {
  'use strict';

  const NS = 'gba_v1_'; 
  const USERS_KEY = `${NS}users`;
  const SESSION_KEY = `${NS}session`;

  function normalizeLRN(lrn) {
    if (lrn === null || lrn === undefined) return '';
    let s = String(lrn).trim();
    if (s.endsWith('.0')) s = s.slice(0, -2);
    const digits = s.replace(/\D/g, '');
    if (digits.length > 12) return digits.slice(0, 12);
    if (digits.length < 12) return digits.padStart(12, '0');
    return digits;
  }

  function _get(key, fallback = null) {
    try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; }
    catch (e) { console.error('[Store] get error', key, e); return fallback; }
  }

  function _set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch (e) { console.error('[Store] set error', key, e); return false; }
  }

  function _remove(key) { try { localStorage.removeItem(key); } catch (e) {} }

  // Names / section are shown with innerHTML on many pages: never keep markup characters.
  function cleanText(v, max) {
    return String(v === null || v === undefined ? '' : v).replace(/[<>"`&\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, max || 60);
  }
  const TEXT_FIELDS = ['lastName', 'firstName', 'middleName', 'section', 'gradeLevel', 'sex',
    'LastName', 'FirstName', 'MiddleName', 'Section', 'GradeLevel', 'Sex'];
  function _cleanUser(u) {
    const out = { ...u };
    TEXT_FIELDS.forEach((k) => { if (k in out && typeof out[k] !== 'object') out[k] = cleanText(out[k]); });
    return out;
  }

  function getAllUsers() {
    let users = _get(USERS_KEY, []);
    if (!Array.isArray(users)) users = [];
    let repaired = false;
    users = users.map(u => {
      const fixedLrn = normalizeLRN(u.lrn || u.LRN);
      const c = _cleanUser({ ...u, lrn: fixedLrn });
      if (JSON.stringify(c) !== JSON.stringify(u)) repaired = true;
      return c;
    });
    if (repaired) _set(USERS_KEY, users);
    return users;
  }

  function saveUser(user) {
    if (!user || !user.lrn) throw new Error('ERR_BAD_USER: User or LRN missing');
    const lrn = normalizeLRN(user.lrn);
    const cleanUser = _cleanUser({ ...user, lrn });
    const users = getAllUsers();
    const idx = users.findIndex((u) => u.lrn === lrn);
    if (idx >= 0) users[idx] = { ...users[idx], ...cleanUser };
    else users.push(cleanUser);
    _set(USERS_KEY, users);
    return cleanUser;
  }

  function getUser(lrn) {
    const normalized = normalizeLRN(lrn);
    return getAllUsers().find((u) => u.lrn === normalized) || null;
  }

  function deleteUser(lrn) {
    const normalized = normalizeLRN(lrn);
    const users = getAllUsers().filter((u) => u.lrn !== normalized);
    _set(USERS_KEY, users);
    _remove(`${NS}progress_${normalized}`);
    _remove(`${NS}scores_${normalized}`);
    _remove(`${NS}badges_${normalized}`);
    Object.keys(getPoints(normalized)).forEach((k) => _remove(`${NS}points_${normalized}_${k}`));
  }

  function setSession(lrn) { const normalized = normalizeLRN(lrn); _set(SESSION_KEY, { lrn: normalized, startedAt: Date.now() }); }
  function getSession() { const sess = _get(SESSION_KEY, null); if (sess && sess.lrn) sess.lrn = normalizeLRN(sess.lrn); return sess; }
  function clearSession() { _remove(SESSION_KEY); }
  function getCurrentUser() { const session = getSession(); if (!session) return null; return getUser(session.lrn); }

  function getProgress(lrn) {
    const normalized = normalizeLRN(lrn);
    return _get(`${NS}progress_${normalized}`, { biol1: { weeks: {}, completed: [] }, biol2: { weeks: {}, completed: [] } });
  }

  function saveProgress(lrn, progress) {
    const normalized = normalizeLRN(lrn);
    _set(`${NS}progress_${normalized}`, progress);
  }

  function markDayComplete(lrn, subject, week, day) {
    const normalized = normalizeLRN(lrn);
    const p = getProgress(normalized);
    if (!p[subject]) p[subject] = { weeks: {}, completed: [] };
    if (!p[subject].weeks[week]) p[subject].weeks[week] = {};
    p[subject].weeks[week][day] = { completed: true, completedAt: new Date().toISOString() };
    const key = `${subject}-w${week}-d${day}`;
    if (!p[subject].completed.includes(key)) p[subject].completed.push(key);
    saveProgress(normalized, p);
  }

  // Term Exam ay dapat NESTED: te = { 'biol1-te': {...} }. Ang lumang flat na te ({score,total,...}) ay inaayos dito.
  function _repairScores(scores) {
    if (!scores || typeof scores !== 'object') return scores;
    ['biol1', 'biol2'].forEach((subj) => {
      const s = scores[subj];
      if (!s) return;
      const te = s.te;
      if (te && typeof te === 'object' && ['score', 'percent', 'total', 'passed'].some((k) => te[k] !== undefined && typeof te[k] !== 'object')) {
        s.te = { [`${subj}-te`]: te };
      }
      if (te === null) s.te = {};
      if (!s.activities) s.activities = {};
    });
    return scores;
  }

  // Raw store (keeps teacher "removed" tombstones so they keep syncing)
  function _rawScores(normalized) {
    const scores = _get(`${NS}scores_${normalized}`, { biol1: { quizzes: {}, st: {}, pt: {}, te: {}, activities: {} }, biol2: { quizzes: {}, st: {}, pt: {}, te: {}, activities: {} } });
    return _repairScores(scores);
  }

  // What pages see: entries the teacher removed are hidden
  // Hides teacher-removed entries always, and unfinished "in-progress" markers
  // unless opts.includePending (only the student test screens need those).
  function getScores(lrn, opts) {
    const keepPending = !!(opts && opts.includePending);
    const scores = _rawScores(normalizeLRN(lrn));
    Object.keys(scores || {}).forEach((subj) => {
      const s = scores[subj];
      if (!s || typeof s !== 'object') return;
      Object.keys(s).forEach((type) => {
        const m = s[type];
        if (!m || typeof m !== 'object') return;
        Object.keys(m).forEach((id) => {
          const e = m[id];
          if (!e || typeof e !== 'object') return;
          if (e.removed) delete m[id];
          else if (!keepPending && e.status === 'in-progress' && (e.score === null || e.score === undefined)) delete m[id];
        });
      });
    });
    return scores;
  }

  function saveScore(lrn, subject, type, id, data) {
    const normalized = normalizeLRN(lrn);
    const scores = _rawScores(normalized);
    if (!scores[subject]) scores[subject] = {};
    if (!scores[subject][type]) scores[subject][type] = {};
    scores[subject][type][id] = { ...data, timestamp: new Date().toISOString() };
    _set(`${NS}scores_${normalized}`, scores);
    return scores[subject][type][id];
  }

  /* ---------- Retakes (Remediation): scores[subject].retakes[aid] = { attempts:[...] } ---------- */
  function mergeRetakeRecord(a, b) {
    if (!a || typeof a !== 'object') return b || a;
    if (!b || typeof b !== 'object') return a;
    const seen = {}, all = [];
    (a.attempts || []).concat(b.attempts || []).forEach((x) => {
      if (!x || typeof x !== 'object') return;
      const tt = Date.parse(x.timestamp || ''); const k = isNaN(tt) ? String(x.timestamp || '') : String(Math.floor(tt / 1000));
      if (seen[k]) { if (!seen[k].formCode && x.formCode) Object.assign(seen[k], JSON.parse(JSON.stringify(x))); return; }
      seen[k] = JSON.parse(JSON.stringify(x)); all.push(seen[k]);
    });
    const t = (o) => { const v = Date.parse((o && (o.timestamp || o.at)) || ''); return isNaN(v) ? 0 : v; };
    all.sort((x, y) => t(x) - t(y));
    all.forEach((x, i) => { x.n = i + 1; });
    const out = { attempts: all, extraAllowed: Math.max(Number(a.extraAllowed) || 0, Number(b.extraAllowed) || 0) };
    const p = (t(a.practice) >= t(b.practice) ? a.practice : b.practice) || null;
    if (p) out.practice = p;
    out.updatedAt = (a.updatedAt || '') > (b.updatedAt || '') ? a.updatedAt : (b.updatedAt || a.updatedAt || '');
    return out;
  }

  /** Add a retake attempt (patch.attempt), practice result (patch.practice) or extraAllowed. */
  function saveRetake(lrn, subject, aid, patch) {
    const normalized = normalizeLRN(lrn);
    const scores = _rawScores(normalized);
    if (!scores[subject]) scores[subject] = {};
    if (!scores[subject].retakes) scores[subject].retakes = {};
    const inc = { attempts: patch.attempt ? [patch.attempt] : [], extraAllowed: patch.extraAllowed || 0, updatedAt: new Date().toISOString() };
    if (patch.practice) inc.practice = patch.practice;
    scores[subject].retakes[aid] = mergeRetakeRecord(scores[subject].retakes[aid] || { attempts: [] }, inc);
    _set(`${NS}scores_${normalized}`, scores);
    return scores[subject].retakes[aid];
  }

  function getRetake(lrn, subject, aid) {
    const s = _rawScores(normalizeLRN(lrn));
    return (s[subject] && s[subject].retakes && s[subject].retakes[aid]) || null;
  }

  function deleteScore(lrn, subject, type, id) {
    const normalized = normalizeLRN(lrn);
    const scores = _rawScores(normalized);
    if (scores[subject] && scores[subject][type] && scores[subject][type][id] !== undefined) {
      delete scores[subject][type][id];
      _set(`${NS}scores_${normalized}`, scores);
      return true;
    }
    return false;
  }

  /* ---------- Lesson activity results (Activity 1 / Activity 2 / Formative) ---------- */
  // Pinapanatili ang pinakamataas na percent (ang "Practice Again" ay hindi dapat magpababa ng pasadong score).
  function saveActivity(lrn, subject, id, data) {
    const normalized = normalizeLRN(lrn);
    const scores = _rawScores(normalized);
    if (!scores[subject]) scores[subject] = {};
    if (!scores[subject].activities) scores[subject].activities = {};
    const prev = scores[subject].activities[id];
    const next = { ...data, timestamp: new Date().toISOString() };
    if (prev) {
      next.attempts = Math.max(Number(prev.attempts) || 0, Number(data.attempts) || 0);
      if ((Number(prev.percent) || 0) > (Number(next.percent) || 0)) {
        next.percent = prev.percent; next.score = prev.score; next.passed = prev.passed;
      }
    }
    scores[subject].activities[id] = next;
    _set(`${NS}scores_${normalized}`, scores);
    return next;
  }

  /* ---------- Daily points: { 'biol1_w1_d2': 40 } ---------- */
  function getPoints(lrn) {
    const normalized = normalizeLRN(lrn);
    const prefix = `${NS}points_${normalized}_`;
    const out = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(prefix)) {
        try { out[k.slice(prefix.length)] = Number(JSON.parse(localStorage.getItem(k))) || 0; } catch (e) { /* skip */ }
      }
    }
    return out;
  }

  function mergePoints(lrn, incoming) {
    const normalized = normalizeLRN(lrn);
    let changed = false;
    Object.keys(incoming || {}).forEach((k) => {
      const key = `${NS}points_${normalized}_${k}`;
      const cur = _get(key, 0) || 0;
      const inc = Number(incoming[k]) || 0;
      if (inc > cur) { _set(key, inc); changed = true; }
    });
    return changed;
  }

  function getBadges(lrn) {
    const normalized = normalizeLRN(lrn);
    return _get(`${NS}badges_${normalized}`, { biol1: [], biol2: [] });
  }

  function awardBadge(lrn, subject, badgeId) {
    const normalized = normalizeLRN(lrn);
    const badges = getBadges(normalized);
    if (!badges[subject]) badges[subject] = [];
    if (!badges[subject].includes(badgeId)) {
      badges[subject].push(badgeId);
      _set(`${NS}badges_${normalized}`, badges);
      return true;
    }
    return false;
  }

  function getDailyPoints(lrn, subject, week, day) {
    const normalized = normalizeLRN(lrn);
    return _get(`${NS}points_${normalized}_${subject}_w${week}_d${day}`, 0);
  }

  function addDailyPoints(lrn, subject, week, day, points) {
    const normalized = normalizeLRN(lrn);
    const key = `${NS}points_${normalized}_${subject}_w${week}_d${day}`;
    const current = _get(key, 0);
    const updated = current + points;
    _set(key, updated);
    return updated;
  }

  // Daily points are the SUM of the best run of each activity (Practice Again cannot farm points)
  function setDailyPointsBest(lrn, subject, week, day, activity, runPoints) {
    const normalized = normalizeLRN(lrn);
    const bestKey = `${NS}actpts_${normalized}_${subject}_w${week}_d${day}`;
    const best = _get(bestKey, {}) || {};
    const v = Math.max(0, Math.round(Number(runPoints) || 0));
    if (!(activity in best) || v > best[activity]) best[activity] = v;
    _set(bestKey, best);
    const total = Object.values(best).reduce((a, x) => a + (Number(x) || 0), 0);
    const key = `${NS}points_${normalized}_${subject}_w${week}_d${day}`;
    const cur = Number(_get(key, 0)) || 0;
    // never lower what is already stored (it may come from another device)
    if (total > cur) _set(key, total);
    return Math.max(total, cur);
  }

  function getAttempts(lrn, assessmentId) {
    const normalized = normalizeLRN(lrn);
    return _get(`${NS}attempts_${normalized}_${assessmentId}`, 0);
  }

  function incrementAttempts(lrn, assessmentId) {
    const normalized = normalizeLRN(lrn);
    const key = `${NS}attempts_${normalized}_${assessmentId}`;
    const n = _get(key, 0) + 1;
    _set(key, n);
    return n;
  }

  function lockAssessment(lrn, assessmentId, lockData) {
    const normalized = normalizeLRN(lrn);
    _set(`${NS}lock_${normalized}_${assessmentId}`, { locked: true, ...lockData, lockedAt: new Date().toISOString() });
  }

  function isAssessmentLocked(lrn, assessmentId) {
    const normalized = normalizeLRN(lrn);
    const lock = _get(`${NS}lock_${normalized}_${assessmentId}`, null);
    return lock && lock.locked;
  }

  function unlockAssessment(lrn, assessmentId) {
    const normalized = normalizeLRN(lrn);
    _remove(`${NS}lock_${normalized}_${assessmentId}`);
  }

  function exportAll(lrn) {
    const normalized = normalizeLRN(lrn);
    const user = getUser(normalized);
    if (!user) return null;
    return { version: '1.1.0', exportedAt: new Date().toISOString(), user, progress: getProgress(normalized), scores: getScores(normalized), badges: getBadges(normalized), points: getPoints(normalized) };
  }

  function importAll(payload) {
    if (!payload || !payload.user) throw new Error('Invalid backup payload');
    saveUser(payload.user);
    if (payload.progress) saveProgress(payload.user.lrn, payload.progress);
    if (payload.scores) _set(`${NS}scores_${normalizeLRN(payload.user.lrn)}`, payload.scores);
    if (payload.badges) _set(`${NS}badges_${normalizeLRN(payload.user.lrn)}`, payload.badges);
    if (payload.points) mergePoints(payload.user.lrn, payload.points);
    return true;
  }

  function clearAll() {
    Object.keys(localStorage).filter((k) => k.startsWith(NS)).forEach((k) => localStorage.removeItem(k));
  }

  return {
    normalizeLRN,
    getAllUsers, saveUser, getUser, deleteUser,
    setSession, getSession, clearSession, getCurrentUser,
    getProgress, saveProgress, markDayComplete,
    getScores, saveScore, deleteScore, saveActivity, saveRetake, getRetake, mergeRetakeRecord,
    getPoints, mergePoints,
    getBadges, awardBadge,
    getDailyPoints, addDailyPoints, setDailyPointsBest, cleanText,
    getAttempts, incrementAttempts,
    lockAssessment, isAssessmentLocked, unlockAssessment,
    exportAll, importAll,
    clearAll
  };
})();
