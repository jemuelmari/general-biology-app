/* ============================================================
   dashboard.js — Student dashboard logic
   Version: 2.0.5 (Sync before logout)
   ============================================================ */

(() => {
  'use strict';

  const $ = (sel) => document.querySelector(sel);
  const NS = 'gba_v1_';

  function getCurrentUser() {
    try {
      const sessionRaw = localStorage.getItem(`${NS}session`);
      if (!sessionRaw) return null;
      const session = JSON.parse(sessionRaw);
      const usersRaw = localStorage.getItem(`${NS}users`);
      if (!usersRaw) return null;
      const users = JSON.parse(usersRaw);
      const normalizedLrn = String(session.lrn).replace(/\D/g, '').padStart(12, '0');
      
      const user = users.find(u => {
        const uLrn = String(u.LRN || u.lrn || '').replace(/\D/g, '').padStart(12, '0');
        return uLrn === normalizedLrn;
      });
      
      if (!user) return null;
      
      return {
        lrn: user.LRN || user.lrn,
        firstName: user.FirstName || user.firstName,
        lastName: user.LastName || user.lastName,
        middleName: user.MiddleName || user.middleName || '',
        gradeLevel: user.GradeLevel || user.gradeLevel,
        section: user.Section || user.section,
        sex: user.Sex || user.sex || '',
      };
    } catch (e) { return null; }
  }

  function getProgress(lrn) {
    try {
      const raw = localStorage.getItem(`${NS}progress_${lrn}`);
      if (raw) return JSON.parse(raw);
      const users = JSON.parse(localStorage.getItem(`${NS}users`) || '[]');
      const user = users.find(u => String(u.LRN || u.lrn) === String(lrn));
      if (user && user.ProgressObj) return user.ProgressObj;
      if (user && user.ProgressJSON) return JSON.parse(user.ProgressJSON);
      return { biol1: { completed: [], weeks: {} }, biol2: { completed: [], weeks: {} } };
    } catch (e) {
      return { biol1: { completed: [], weeks: {} }, biol2: { completed: [], weeks: {} } };
    }
  }

  function getScores(lrn) {
    try {
      const raw = localStorage.getItem(`${NS}scores_${lrn}`);
      if (raw) return JSON.parse(raw);
      const users = JSON.parse(localStorage.getItem(`${NS}users`) || '[]');
      const user = users.find(u => String(u.LRN || u.lrn) === String(lrn));
      if (user && user.ScoresObj) return user.ScoresObj;
      if (user && user.ScoresJSON) return JSON.parse(user.ScoresJSON);
      return { biol1: { quizzes: {}, st: {}, pt: {}, te: null }, biol2: { quizzes: {}, st: {}, pt: {}, te: null } };
    } catch (e) {
      return { biol1: { quizzes: {}, st: {}, pt: {}, te: null }, biol2: { quizzes: {}, st: {}, pt: {}, te: null } };
    }
  }

  function getBadges(lrn) {
    try {
      const raw = localStorage.getItem(`${NS}badges_${lrn}`);
      if (raw) return JSON.parse(raw);
      const users = JSON.parse(localStorage.getItem(`${NS}users`) || '[]');
      const user = users.find(u => String(u.LRN || u.lrn) === String(lrn));
      if (user && user.BadgesObj) return user.BadgesObj;
      if (user && user.BadgesJSON) return JSON.parse(user.BadgesJSON);
      return { biol1: [], biol2: [] };
    } catch (e) {
      return { biol1: [], biol2: [] };
    }
  }

  const user = getCurrentUser();
  if (!user) {
    window.location.replace('login.html');
    return;
  }

  function formatLRN(lrn) {
    return String(lrn).replace(/(\d{3})(\d{4})(\d{4})/, '$1-$2-$3');
  }

  const firstName = user.firstName || 'Student';
  const lastName = user.lastName || '';
  const section = user.section || '';
  const gradeLevel = user.gradeLevel || '';
  const lrn = user.lrn;

  const userPill = $('#user-pill');
  if (userPill) userPill.textContent = `${firstName} ${lastName.charAt(0)}. · ${section}`;

  const initials = `${firstName.charAt(0)}${lastName.charAt(0)}`.toUpperCase();
  const dashAvatar = $('#dash-avatar');
  if (dashAvatar) dashAvatar.textContent = initials || '?';

  const greetingName = $('#greeting-name');
  if (greetingName) greetingName.textContent = `Hello, ${firstName}! 👋`;

  const greetingMeta = $('#greeting-meta');
  if (greetingMeta) {
    greetingMeta.innerHTML = `
      <span>🎓 LRN: ${formatLRN(lrn)}</span>
      <span>📘 Grade ${gradeLevel} — ${section}</span>
    `;
  }

  const progress = getProgress(lrn);
  const scores = (() => {
    const raw = getScores(lrn);
    if (!window.Retake) return raw;
    const out = Object.assign({}, raw);
    ['biol1', 'biol2'].forEach((sj) => { if (raw[sj]) out[sj] = Retake.gradeView(raw[sj]); });
    return out;
  })();
  const badges = getBadges(lrn);

  function computeStanding() {
    const allSTs = [];
    ['biol1', 'biol2'].forEach((subj) => {
      const st = scores[subj]?.st || {};
      Object.values(st).forEach((s) => {
        if (s && s.total && !s.removed && s.score !== null && s.score !== undefined) allSTs.push((s.score / s.total) * 100);
      });
    });
    if (!allSTs.length) return { label: 'No data yet', key: 'on-track', avg: null };
    const avg = allSTs.reduce((a, b) => a + b, 0) / allSTs.length;
    let label = 'On Track', key = 'on-track';
    const pass = (typeof CONFIG !== 'undefined' && CONFIG.PASSING_PERCENT) || 70;
    if (avg >= 90) { label = 'Enrichment'; key = 'enrichment'; }
    else if (avg >= pass) { label = 'On Track'; key = 'on-track'; }
    else if (avg >= pass - 10) { label = 'Remediation'; key = 'remediation'; }
    else { label = 'Urgent'; key = 'urgent'; }
    return { label, key, avg };
  }

  const standing = computeStanding();

  const standingBadge = $('#standing-badge');
  if (standingBadge) {
    standingBadge.innerHTML = `
      <div class="dash-hero-badge ${standing.key}">
        <span class="dot"></span>
        <span>${standing.label}${standing.avg !== null ? ` · ${standing.avg.toFixed(1)}%` : ''}</span>
      </div>
    `;
  }

  const stats = [
    { value: (progress.biol1?.completed?.length || 0), label: 'Bio 1 Days Done', icon: '🔬', color: 'green' },
    { value: (progress.biol2?.completed?.length || 0), label: 'Bio 2 Days Done', icon: '🌱', color: 'blue' },
    { value: (badges.biol1?.length || 0) + (badges.biol2?.length || 0), label: 'Total Badges', icon: '🏆', color: 'amber' },
    { value: standing.avg !== null ? `${standing.avg.toFixed(0)}%` : '—', label: 'ST Average', icon: '📊', color: 'purple' }
  ];

  const quickStats = $('#quick-stats');
  if (quickStats) {
    quickStats.innerHTML = stats.map((s) => `
      <div class="qs-card ${s.color}">
        <div class="qs-icon">${s.icon}</div>
        <div class="qs-info">
          <div class="qs-value">${s.value}</div>
          <div class="qs-label">${s.label}</div>
        </div>
      </div>
    `).join('');
  }

  const subjects = [
    { id: 'biol1', title: 'General Biology 1', desc: 'Cell · Cell Cycle · Transport · Biomolecules · Energy', icon: '🔬', totalWeeks: 10 },
    { id: 'biol2', title: 'General Biology 2', desc: 'Organismal Biology · Genetics · Evolution · Systematics', icon: '🌱', totalWeeks: 10 }
  ];

  const subjectsGrid = $('#subjects-grid');
  if (subjectsGrid) {
    subjectsGrid.innerHTML = subjects.map((s) => {
      const done = progress[s.id]?.completed?.length || 0;
      const totalDays = s.totalWeeks * 4;
      const pct = Math.round((done / totalDays) * 100);
      return `
        <div class="subject-card" data-subject="${s.id}">
          <div style="font-size:2rem;">${s.icon}</div>
          <h3>${s.title}</h3>
          <p class="text-muted text-small">${s.desc}</p>
          <div class="progress-bar"><div class="progress-fill" style="width:${pct}%;"></div></div>
          <p class="text-small text-muted">${done}/${totalDays} days · ${pct}% complete</p>
        </div>
      `;
    }).join('');
  }

  document.querySelectorAll('[data-subject]').forEach((card) => {
    card.addEventListener('click', () => {
      window.location.href = `${card.dataset.subject}/index.html`;
    });
  });

  const allBadges = [
    { id: 'historian',        icon: '🏆', name: 'Historian' },
    { id: 'speed-scholar',    icon: '⚡', name: 'Speed Scholar' },
    { id: 'perfect-run',      icon: '🎯', name: 'Perfect Run' },
    { id: 'postulate-master', icon: '🧠', name: 'Postulate Master' },
    { id: 'quick-thinker',    icon: '⚡', name: 'Quick Thinker' },
    { id: 'flawless',         icon: '💎', name: 'Flawless' },
    { id: 'system-master',    icon: '🏆', name: 'System Master' },
    { id: 'classifier-pro',   icon: '🧠', name: 'Classifier Pro' }
  ];

  const earnedSet = new Set([...(badges.biol1 || []), ...(badges.biol2 || [])]);

  const badgeTotal = $('#badge-total');
  if (badgeTotal) badgeTotal.textContent = `🏆 ${earnedSet.size} badges earned`;
  const badgeWeek = $('#badge-week');
  if (badgeWeek) badgeWeek.textContent = `This week: ${earnedSet.size}`;

  const badgeGallery = $('#badge-gallery');
  if (badgeGallery) {
    badgeGallery.innerHTML = allBadges.map((b) => {
      const earned = earnedSet.has(b.id);
      return `
        <div class="badge-item ${earned ? '' : 'locked'}">
          <div class="badge-icon">${b.icon}</div>
          <div class="badge-name">${b.name}</div>
        </div>
      `;
    }).join('');
  }

  /* ============================================================
     Sync Status System — White Bold Text
     ============================================================ */

  const statusPill = $('#sync-status-pill');
  const statusBanner = $('#sync-status-banner');
  const forceSyncBtn = $('#btn-force-sync');

  function getSyncState() {
    const online = navigator.onLine;
    let queue = { count: 0 };
    try {
      if (typeof Sync !== 'undefined' && Sync.getQueueStatus) queue = Sync.getQueueStatus() || queue;
      else if (typeof SyncMaster !== 'undefined' && SyncMaster.getQueueStatus) queue = SyncMaster.getQueueStatus() || queue;
    } catch (e) { /* ignore */ }
    const lastPush = localStorage.getItem(`${NS}last_push_at`);
    if (!online) return { key: 'offline', label: 'Offline', color: '#ed6c02', queue };
    if (queue.count > 0) return { key: 'pending', label: queue.count + ' pending', color: '#ed6c02', queue, lastPush };
    if (lastPush) {
      const ago = Math.round((Date.now() - new Date(lastPush).getTime()) / 1000);
      const agoStr = ago < 60 ? ago + 's ago' : ago < 3600 ? Math.floor(ago / 60) + 'm ago' : Math.floor(ago / 86400) + 'd ago';
      return { key: 'synced', label: 'Synced ' + agoStr, color: '#2e7d32', queue, lastPush };
    }
    return { key: 'unknown', label: 'Not yet synced', color: '#78909c', queue };
  }

  function renderSyncStatus() {
    const state = getSyncState();
    if (statusPill) {
      statusPill.style.display = 'inline-flex';
      // ITO ANG BINAGO: Solid background, white bold text
      statusPill.style.background = state.color;
      statusPill.style.color = '#ffffff';
      statusPill.style.fontWeight = 'bold';
      statusPill.style.border = '1px solid ' + state.color;
      statusPill.textContent =
        state.key === 'synced' ? '🟢 ' + state.label :
        state.key === 'pending' ? '🟡 ' + state.label :
        state.key === 'offline' ? '📴 ' + state.label : '🔵 ' + state.label;
    }
  }

  setInterval(renderSyncStatus, 10000);
  window.addEventListener('online', renderSyncStatus);
  window.addEventListener('offline', renderSyncStatus);
  window.addEventListener('sync-queue-changed', renderSyncStatus);
  renderSyncStatus();

  /* ============================================================
     Sync Code / Backup / Restore / Force Sync
     IBINALIK: nawala ang mga handler na ito noong v2.0.2 rewrite
     (commit 315839e), kaya walang nangyayari kapag pinipindot ang buttons.
     ============================================================ */

  function toast(msg, type) {
    try { if (typeof APP !== 'undefined' && APP.toast) { APP.toast(msg, type || 'info'); return; } } catch (e) { /* fall through */ }
    alert(msg);
  }

  const syncReady = () => typeof Sync !== 'undefined' && Sync && typeof Sync.backendEnabled === 'function';
  const backendOn = () => { try { return syncReady() && !!Sync.backendEnabled(); } catch (e) { return false; } };

  /* ---- Generate Sync Code ---- */
  const syncCodeBtn = $('#btn-sync-code');
  const syncOutput = $('#sync-output');
  // Hindi binabago ang label ng button (para hindi magbago ang layout); kung ano ang nasa HTML ang ibabalik.
  const SYNC_CODE_LABEL = syncCodeBtn ? syncCodeBtn.textContent : '🔑 Generate Sync Code';
  const syncCodeLabel = () => SYNC_CODE_LABEL;

  if (syncCodeBtn) {
    syncCodeBtn.addEventListener('click', async () => {
      if (!syncReady() || typeof Sync.generateSyncCode !== 'function') {
        return toast('Sync module not loaded. Please refresh the page (Ctrl+Shift+R).', 'danger');
      }
      syncCodeBtn.disabled = true;
      syncCodeBtn.textContent = '⏳ Generating...';
      try {
        const result = await Sync.generateSyncCode(lrn, null);
        const modeLabel = result.mode === 'backend'
          ? '<span style="color:var(--color-success);">✅ Works across devices</span>'
          : '<span style="color:var(--color-warning);">⚠️ Only works on THIS device</span>';
        if (syncOutput) {
          syncOutput.innerHTML =
            '<div class="alert alert-success"><strong>✅ Sync Code Generated!</strong>' +
            '<div style="font-family:monospace;font-size:1.4rem;margin:12px 0;text-align:center;padding:12px;background:#fff;border-radius:6px;letter-spacing:1px;">' +
            String(result.code).replace(/[<>&]/g, '') + '</div>' +
            '<p class="text-small">Mode: ' + modeLabel + '</p></div>';
        }
        toast('Sync code generated!', 'success');
      } catch (e) {
        console.error('[Dashboard] Generate Sync Code failed:', e);
        toast('Failed: ' + (e && e.message ? e.message : e), 'danger');
      } finally {
        syncCodeBtn.disabled = false;
        syncCodeBtn.textContent = syncCodeLabel();
      }
    });
  }

  /* ---- Download Backup (JSON) ---- */
  const exportBtn = $('#btn-export-json');
  if (exportBtn) {
    exportBtn.addEventListener('click', async () => {
      try {
        let fn;
        if (syncReady() && typeof Sync.exportAsFile === 'function') fn = await Sync.exportAsFile(lrn, null);
        else if (typeof Backup !== 'undefined' && Backup.downloadBackup) fn = Backup.downloadBackup(lrn);   // fallback
        else throw new Error('Backup module not loaded. Please refresh the page.');
        toast('Saved: ' + fn, 'success');
      } catch (e) {
        console.error('[Dashboard] Download Backup failed:', e);
        // Huling panangga: kung pumalya ang Sync.exportAsFile, subukan ang Backup.downloadBackup
        try {
          if (typeof Backup !== 'undefined' && Backup.downloadBackup) {
            const fn2 = Backup.downloadBackup(lrn);
            return toast('Saved: ' + fn2, 'success');
          }
        } catch (e2) { console.error('[Dashboard] Backup fallback failed:', e2); }
        toast('Export failed: ' + (e && e.message ? e.message : e), 'danger');
      }
    });
  }

  /* ---- Restore from Backup ---- */
  const importBtn = $('#btn-import-json');
  const importFile = $('#import-file');
  if (importBtn && importFile) {
    importBtn.addEventListener('click', () => importFile.click());
    importFile.addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        if (typeof Backup === 'undefined' || !Backup.uploadBackup) throw new Error('Backup module not loaded. Please refresh the page.');
        const data = await Backup.uploadBackup(file);
        const name = (data && data.user && data.user.firstName) || 'student';
        toast('Backup restored for ' + name + '!', 'success');
        setTimeout(() => location.reload(), 900);
      } catch (err) {
        console.error('[Dashboard] Restore failed:', err);
        toast('Import failed: ' + (err && err.message ? err.message : err), 'danger');
      }
      e.target.value = '';
    });
  }

  /* ---- Force Sync Now ---- */
  async function doForceSync() {
    if (!backendOn()) return toast('Backend not configured.', 'warning');
    if (!navigator.onLine) return toast('Still offline — try again later.', 'warning');

    if (forceSyncBtn) { forceSyncBtn.disabled = true; forceSyncBtn.textContent = '⏳ Syncing...'; }
    try {
      // 1) ipadala ang naka-pila; 2) i-push ang kasalukuyang progress
      // Two-way: ipadala ang naka-queue + kumpletong snapshot, tapos hilahin ang pinakabago mula sa ibang device
      const result = (typeof Sync.flushQueue === 'function' ? await Sync.flushQueue() : null) || {};
      let pushed = false, pulledChanged = false;
      if (typeof SyncMaster !== 'undefined' && SyncMaster.syncNow) {
        const r = await SyncMaster.syncNow(lrn);
        pushed = !!r.pushed; pulledChanged = !!r.changed;
        if (!r.ok) console.warn('[Dashboard] syncNow:', r);
      } else if (typeof Sync.pushProgressToBackend === 'function') {
        const r = await Sync.pushProgressToBackend(lrn, null);
        pushed = !!(r && r.ok);
        if (r && !r.ok) console.warn('[Dashboard] pushProgress:', r);
      }
      if (pushed || result.flushed > 0) {
        localStorage.setItem(`${NS}last_push_at`, new Date().toISOString());
        toast('✅ Synced' + (result.flushed ? ' (' + result.flushed + ' queued item(s) sent)' : '') + (pulledChanged ? ' — new data from another device loaded' : ''), 'success');
        if (pulledChanged) setTimeout(() => location.reload(), 900);
      } else if (result.remaining > 0) {
        toast(result.remaining + ' item(s) still pending — try again.', 'warning');
      } else {
        toast('Sync failed. Check your internet and try again.', 'warning');
      }
      renderSyncStatus();
    } catch (err) {
      console.error('[Dashboard] Force Sync failed:', err);
      toast('Sync failed: ' + (err && err.message ? err.message : err), 'danger');
    } finally {
      if (forceSyncBtn) { forceSyncBtn.disabled = false; forceSyncBtn.textContent = '🔄 Force Sync Now'; }
    }
  }
  if (forceSyncBtn) forceSyncBtn.addEventListener('click', doForceSync);

  /* ============================================================
     Log Out — i-sync muna ang progress bago umalis
     (Dati: binubura lang ang session, kaya hindi na-se-send ang mga huling progress/score.)
     ============================================================ */
  const withTimeout = (p, ms) => Promise.race([
    Promise.resolve(p),
    new Promise((resolve) => setTimeout(() => resolve({ ok: false, error: 'timeout' }), ms))
  ]);

  function showBusyOverlay(msg) {
    const o = document.createElement('div');
    o.style.cssText = 'position:fixed;inset:0;background:rgba(255,255,255,0.95);display:flex;align-items:center;justify-content:center;z-index:99999;font-family:Segoe UI,sans-serif;';
    o.innerHTML = '<div style="text-align:center;"><div style="font-size:2rem;">☁️</div><div style="font-weight:600;color:#1b7a3d;margin-top:8px;"></div></div>';
    o.querySelector('div > div:last-child').textContent = msg;
    document.body.appendChild(o);
    return () => o.remove();
  }

  async function syncBeforeLogout() {
    if (!backendOn()) return { ok: true, skipped: true };   // walang backend = walang ise-sync
    let pushed = { ok: false };
    try {
      // 1) ipadala muna ang mga naka-pila (hindi pa nasend na score/progress)
      if (typeof Sync !== 'undefined' && Sync.flushQueue) await withTimeout(Sync.flushQueue(), 10000);
      if (typeof SyncMaster !== 'undefined' && SyncMaster.flushQueue) await withTimeout(SyncMaster.flushQueue(), 10000);
      // 2) i-push ang kumpletong kasalukuyang data (progress + scores + badges). Kapag pumalya, kusa itong ilalagay sa queue.
      if (typeof SyncMaster !== 'undefined' && SyncMaster.pushMasterUpdate) pushed = await withTimeout(SyncMaster.pushMasterUpdate(lrn, 'both', 'logout'), 15000);
      else if (Sync.pushProgressToBackend) pushed = await withTimeout(Sync.pushProgressToBackend(lrn, null), 15000);
    } catch (e) { pushed = { ok: false, error: e && e.message }; }
    return { ok: !!(pushed && pushed.ok) };
  }

  const logoutBtn = $('#btn-logout');
  if (logoutBtn) {
    logoutBtn.addEventListener('click', async () => {
      if (logoutBtn.disabled) return;
      if (!confirm('Are you sure you want to log out?')) return;
      logoutBtn.disabled = true;
      const done = showBusyOverlay('Saving your progress...');
      let r;
      try { r = await syncBeforeLogout(); } catch (e) { r = { ok: false }; }
      done();
      if (!r.ok && !r.skipped) {
        const goAnyway = confirm(
          'Your latest progress could not be sent to your teacher yet (you may be offline).\n\n' +
          'It is still saved on this device and will sync automatically the next time you are online.\n\n' +
          'Log out anyway?'
        );
        if (!goAnyway) { logoutBtn.disabled = false; return; }
      }
      localStorage.removeItem(`${NS}session`);
      window.location.replace('login.html');
    });
  }

})();
