/* EduGM Portal – Shared Utilities, Business Logic & UI Primitives */
(function (root) {
  'use strict';

  const APP_STATUSES = [
    'Invitation Sent',
    'Application Submitted',
    'Under Investigation',
    'Additional Information Required',
    'Approved',
    'Rejected',
    'Investment Pending',
    'Investment Verified',
    'Account Activated'
  ];

  const ALLEGATION_CATEGORIES = [
    'Breach of Fiduciary Duty',
    'Misappropriation of Funds',
    'Fraud or Misrepresentation',
    'Breach of Shareholder Agreement',
    'Prolonged Non-Participation / Abandonment',
    'Conflict of Interest / Undisclosed Dealing',
    'Other Material Misconduct'
  ];

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeUrl(url) {
    if (!url || typeof url !== 'string') return '';
    const trimmed = url.trim();
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    return '';
  }

  function formatINR(amount) {
    const n = Number(amount || 0);
    const sign = n < 0 ? '-' : '';
    return sign + '₹' + Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  }

  function formatPct(pct, decimals) {
    const d = decimals == null ? 2 : decimals;
    return Number(pct || 0).toFixed(d) + '%';
  }

  function toTimestampMs(val) {
    if (!val) return 0;
    if (typeof val === 'number') return val;
    if (typeof val.toMillis === 'function') return val.toMillis();
    if (typeof val.toDate === 'function') return val.toDate().getTime();
    if (val.seconds != null) return val.seconds * 1000;
    const parsed = Date.parse(val);
    return Number.isNaN(parsed) ? 0 : parsed;
  }

  function formatDate(val) {
    const ms = toTimestampMs(val);
    if (!ms) return '—';
    return new Date(ms).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function formatDateTime(val) {
    const ms = toTimestampMs(val);
    if (!ms) return '—';
    return new Date(ms).toLocaleString('en-IN', {
      day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
    });
  }

  function toLocalInputValue(ms) {
    const d = new Date(ms || Date.now());
    const pad = (x) => String(x).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function formatCountdown(endsAtMs, nowMs) {
    const now = nowMs || Date.now();
    const diff = endsAtMs - now;
    if (!endsAtMs) return { text: 'No deadline', ended: false, urgent: false };
    if (diff <= 0) return { text: 'Ended', ended: true, urgent: false };
    const totalSec = Math.floor(diff / 1000);
    const days = Math.floor(totalSec / 86400);
    const hours = Math.floor((totalSec % 86400) / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    const pad = (n) => String(n).padStart(2, '0');
    const text = days > 0 ? `${days}d ${pad(hours)}h ${pad(mins)}m ${pad(secs)}s` : `${pad(hours)}h ${pad(mins)}m ${pad(secs)}s`;
    return { text, ended: false, urgent: diff < 86400 * 1000 };
  }

  function statusBadge(status) {
    const raw = String(status || 'unknown');
    const s = raw.toLowerCase();
    const labelMap = {
      gathering_support: 'Gathering Support',
      info_required: 'Info Required',
      no_winner: 'No Winner',
      board_member: 'Board Member',
      account_activated: 'Account Activated',
      nominations: 'Nominations Open'
    };
    const label = escapeHtml(labelMap[s] || raw);
    if (['account activated', 'investment verified', 'active', 'signed', 'approved', 'passed', 'repaid', 'verified'].includes(s)) {
      return `<span class="badge badge-green">${label}</span>`;
    }
    if (['rejected', 'suspended', 'frozen', 'expired', 'revoked', 'removed', 'reversed', 'cancelled', 'no_winner'].includes(s)) {
      return `<span class="badge badge-red">${label}</span>`;
    }
    if (['under investigation', 'additional information required', 'pending', 'info_required', 'investment pending', 'gathering_support', 'nominations', 'correction'].includes(s)) {
      return `<span class="badge badge-amber">${label}</span>`;
    }
    if (['owner', 'board_member'].includes(s)) {
      return `<span class="badge badge-dark">${label}</span>`;
    }
    return `<span class="badge badge-blue">${label}</span>`;
  }

  function renderStatusStepper(currentStatus) {
    const idx = APP_STATUSES.indexOf(currentStatus);
    const isRejected = currentStatus === 'Rejected';
    return `<div class="stepper">${APP_STATUSES.map((st, i) => {
      let cls = 'step-item';
      if (isRejected && st === 'Rejected') cls += ' rejected';
      else if (st === currentStatus) cls += ' current';
      else if (!isRejected && idx >= 0 && i < idx && st !== 'Rejected') cls += ' done';
      return `<div class="${cls}">${escapeHtml(st)}</div>`;
    }).join('')}</div>`;
  }

  // Pure Business Logic: Shareholding & Investment Totals
  function computeShareholdingSummary(ownerSharePct, shareholdersPublic, investments, settings) {
    const cfgGov = (root.EDUGM_CONFIG && root.EDUGM_CONFIG.governance) || {};
    const maxPoolPct = Number((settings && settings.investor_pool_max_pct) ?? cfgGov.investorPoolMaxPct ?? 40);
    const defaultOwnerPct = Number((settings && settings.owner_default_share_pct) ?? cfgGov.ownerDefaultSharePct ?? 60);
    const targetInr = Number((settings && settings.equity_funding_target_inr) ?? cfgGov.equityFundingTargetInr ?? 1000000);

    const activeMembers = (shareholdersPublic || []).filter(m =>
      m && ['investor', 'board_member'].includes(m.role) && m.account_status !== 'removed'
    );
    const ownerEntry = (shareholdersPublic || []).find(m => m && m.role === 'owner');
    const resolvedOwnerShare = ownerSharePct != null
      ? Number(ownerSharePct)
      : (ownerEntry ? Number(ownerEntry.share_percentage || defaultOwnerPct) : defaultOwnerPct);

    const allocatedInvestorPct = activeMembers.reduce((sum, m) => sum + Math.max(0, Number(m.share_percentage || 0)), 0);
    const remainingPoolPct = Math.max(0, Number((maxPoolPct - allocatedInvestorPct).toFixed(4)));
    const activeInvestedCount = activeMembers.filter(m =>
      Number(m.share_percentage || 0) > 0 || m.account_status === 'active' || m.account_status === 'suspended'
    ).length;

    const totals = { Equity: 0, Loan: 0, Donation: 0, Repayments: 0, Reversals: 0 };
    (investments || []).forEach(inv => {
      const amt = Number(inv.amount_inr || 0);
      if (inv.entry_type === 'repayment') {
        totals.Repayments += Math.abs(amt);
        if (inv.category === 'Loan') totals.Loan -= Math.abs(amt);
      } else if (inv.entry_type === 'reversal') {
        totals.Reversals += Math.abs(amt);
        if (totals[inv.category] != null) totals[inv.category] += amt;
      } else if (totals[inv.category] != null) {
        totals[inv.category] += amt;
      }
    });

    const totalRaisedInr = totals.Equity + totals.Loan + totals.Donation;
    const equityTargetProgressPct = targetInr > 0 ? Math.min(100, (Math.max(0, totals.Equity) / targetInr) * 100) : 0;

    return {
      ownerSharePct: Number(resolvedOwnerShare.toFixed(4)),
      investorPoolMaxPct: maxPoolPct,
      allocatedInvestorPct: Number(allocatedInvestorPct.toFixed(4)),
      remainingPoolPct,
      activeInvestorCount: activeMembers.length,
      activeInvestedCount,
      equityFundingTargetInr: targetInr,
      equityTargetProgressPct: Number(equityTargetProgressPct.toFixed(2)),
      totals,
      totalRaisedInr,
      totalTrackedPct: Number((resolvedOwnerShare + allocatedInvestorPct).toFixed(4))
    };
  }

  function calculateImpliedEquityPct(amountInr, equityFundingTargetInr, investorPoolMaxPct) {
    const amt = Number(amountInr || 0);
    const target = Number(equityFundingTargetInr || 0);
    const pool = Number(investorPoolMaxPct || 40);
    if (amt <= 0 || target <= 0 || pool <= 0) return 0;
    return Number(((amt / target) * pool).toFixed(4));
  }

  function validateShareAllocation(currentAllocatedPct, previousInvestorPct, newInvestorPct, maxPoolPct) {
    const nextVal = Number(newInvestorPct);
    if (Number.isNaN(nextVal) || nextVal < 0 || nextVal > 100) {
      return { ok: false, error: 'Share percentage must be between 0% and 100%.' };
    }
    const projectedPool = Number((Number(currentAllocatedPct || 0) - Number(previousInvestorPct || 0) + nextVal).toFixed(4));
    if (projectedPool > Number(maxPoolPct) + 0.0001) {
      return {
        ok: false,
        error: `Allocation exceeds the configured ${maxPoolPct}% investor pool (projected total: ${projectedPool.toFixed(2)}%).`
      };
    }
    return { ok: true, projectedPool };
  }

  function validateRemovalFiling(targetType, allegationCategory, allegationText, proofDescription, proofUrl) {
    if (!['owner', 'investor'].includes(targetType)) {
      return { ok: false, error: 'Invalid removal target type.' };
    }
    if (!allegationCategory || String(allegationCategory).trim().length < 3) {
      return { ok: false, error: 'Select a valid allegation category.' };
    }
    if (!allegationText || String(allegationText).trim().length < 20) {
      return { ok: false, error: 'Detailed allegation is mandatory (minimum 20 characters).' };
    }
    if (!proofDescription || String(proofDescription).trim().length < 10) {
      return { ok: false, error: 'Documentary proof description is mandatory (minimum 10 characters).' };
    }
    if (proofUrl && !safeUrl(proofUrl)) {
      return { ok: false, error: 'Proof URL must start with https:// or http://.' };
    }
    return { ok: true };
  }

  function computeProposalResult(yesPct, noPct, abstainPct, endsAtMs, majorityThresholdPct, totalEligibleSharePct, nowMs) {
    const yes = Number(yesPct || 0);
    const no = Number(noPct || 0);
    const abstain = Number(abstainPct || 0);
    const totalVoted = Number((yes + no + abstain).toFixed(4));
    const eligible = Number(totalEligibleSharePct || 100);
    const threshold = Number(majorityThresholdPct || 50);
    const now = nowMs || Date.now();
    const expired = endsAtMs > 0 && now >= endsAtMs;

    // Crossed strict threshold of total eligible share power
    const requiredShare = eligible * (threshold / 100);
    if (yes > requiredShare || (threshold === 100 && yes >= requiredShare && requiredShare > 0)) {
      return {
        status: 'passed',
        totalVoted,
        decided: true,
        reason: `Passed early: YES share (${yes.toFixed(2)}%) exceeded majority threshold (${requiredShare.toFixed(2)}% of ${eligible.toFixed(2)}% total active share).`
      };
    }
    if (no >= eligible - requiredShare && eligible > 0 && no > 0 && (no > requiredShare)) {
      return {
        status: 'rejected',
        totalVoted,
        decided: true,
        reason: `Rejected early: NO share (${no.toFixed(2)}%) made reaching ${requiredShare.toFixed(2)}% impossible.`
      };
    }
    if (expired) {
      if (totalVoted === 0) {
        return { status: 'expired', totalVoted, decided: true, reason: 'Deadline expired with no ballots cast.' };
      }
      if (yes > no && yes > requiredShare) {
        return {
          status: 'passed',
          totalVoted,
          decided: true,
          reason: `Passed at deadline: YES (${yes.toFixed(2)}%) vs NO (${no.toFixed(2)}%) met the ${requiredShare.toFixed(2)}% requirement.`
        };
      }
      return {
        status: 'rejected',
        totalVoted,
        decided: true,
        reason: `Rejected at deadline: YES (${yes.toFixed(2)}%) did not reach the required ${requiredShare.toFixed(2)}% majority (NO: ${no.toFixed(2)}%).`
      };
    }
    return { status: 'open', totalVoted, decided: false, reason: 'Voting in progress.' };
  }

  function computeElectionResult(candidates, votes, endsAtMs, majorityThresholdPct, totalEligibleSharePct, nowMs) {
    const tally = {};
    (candidates || []).forEach(c => { tally[c.uid] = 0; });
    const seenVoters = new Set();
    let totalVoted = 0;

    (votes || []).forEach(v => {
      if (!v || !v.uid || seenVoters.has(v.uid)) return;
      seenVoters.add(v.uid);
      const w = Math.max(0, Number(v.share_pct || 0));
      totalVoted += w;
      if (tally[v.candidate_uid] == null) tally[v.candidate_uid] = 0;
      tally[v.candidate_uid] += w;
    });

    const eligible = Number(totalEligibleSharePct || 100);
    const threshold = Number(majorityThresholdPct || 50);
    const requiredShare = eligible * (threshold / 100);
    const now = nowMs || Date.now();
    const expired = endsAtMs > 0 && now >= endsAtMs;

    const ranked = (candidates || []).map(c => ({
      ...c,
      votes_share_pct: Number((tally[c.uid] || 0).toFixed(4))
    })).sort((a, b) => b.votes_share_pct - a.votes_share_pct);

    const top = ranked[0] || null;
    if (top && top.votes_share_pct > requiredShare) {
      return {
        status: 'passed',
        winner: top,
        ranked,
        totalVoted: Number(totalVoted.toFixed(4)),
        decided: true,
        reason: `${top.display_name} won with ${top.votes_share_pct.toFixed(2)}% share (required > ${requiredShare.toFixed(2)}%).`
      };
    }
    if (expired) {
      return {
        status: 'no_winner',
        winner: null,
        ranked,
        totalVoted: Number(totalVoted.toFixed(4)),
        decided: true,
        reason: `No winner: deadline expired and no candidate crossed the required ${requiredShare.toFixed(2)}% share majority.`
      };
    }
    return {
      status: 'open',
      winner: null,
      ranked,
      totalVoted: Number(totalVoted.toFixed(4)),
      decided: false,
      reason: 'Election in progress.'
    };
  }

  function downloadCsv(filename, headers, rows) {
    const cell = (v) => {
      const s = String(v == null ? '' : v).replace(/"/g, '""');
      return `"${s}"`;
    };
    const csv = [headers.map(cell).join(','), ...rows.map(r => r.map(cell).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  // Runtime Context populated by app.js
  const ctx = {
    app: null,
    auth: null,
    db: null,
    storage: null,
    config: root.EDUGM_CONFIG || {},
    user: null,
    profile: null,
    settings: null,
    countdownTimers: [],
    clearCountdowns() {
      this.countdownTimers.forEach(id => clearInterval(id));
      this.countdownTimers = [];
    }
  };

  function showToast(msg, type) {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const el = document.createElement('div');
    el.className = 'toast' + (type ? ' ' + type : '');
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => { el.remove(); }, 4200);
  }

  function openModal(title, html, sizeClass) {
    const backdrop = document.getElementById('modal-backdrop');
    const box = document.getElementById('modal-box');
    const titleEl = document.getElementById('modal-title');
    const bodyEl = document.getElementById('modal-body');
    if (!backdrop || !box) return;
    box.className = 'modal-box' + (sizeClass ? ' ' + sizeClass : '');
    titleEl.textContent = title;
    bodyEl.innerHTML = html;
    backdrop.classList.remove('hidden');
  }

  function closeModal() {
    const backdrop = document.getElementById('modal-backdrop');
    const bodyEl = document.getElementById('modal-body');
    if (backdrop) backdrop.classList.add('hidden');
    if (bodyEl) bodyEl.innerHTML = '';
  }

  function confirmAction({ title, message, confirmLabel, danger, onConfirm }) {
    openModal(title || 'Confirm Action', `
      <p class="text-sm text-muted">${escapeHtml(message)}</p>
      <div class="flex justify-end gap-2 mt-3">
        <button type="button" id="cf-cancel" class="btn btn-secondary">Cancel</button>
        <button type="button" id="cf-ok" class="btn ${danger ? 'btn-danger' : 'btn-primary'}">${escapeHtml(confirmLabel || 'Confirm')}</button>
      </div>
    `, 'narrow');
    document.getElementById('cf-cancel').onclick = closeModal;
    document.getElementById('cf-ok').onclick = async () => {
      const btn = document.getElementById('cf-ok');
      btn.disabled = true;
      btn.textContent = 'Processing…';
      try {
        await onConfirm();
        closeModal();
      } catch (err) {
        showToast(err.message || 'Action failed', 'error');
        btn.disabled = false;
        btn.textContent = confirmLabel || 'Confirm';
      }
    };
  }

  function renderEmptyState(title, subtitle) {
    return `<div class="empty-state"><h4>${escapeHtml(title)}</h4><p class="text-sm">${escapeHtml(subtitle || '')}</p></div>`;
  }

  function renderAlert(message, type) {
    return `<div class="alert alert-${type || 'blue'} mb-2">${message}</div>`;
  }

  function formatDbError(err, step, context) {
    const code = (err && err.code) || '';
    const msg = (err && err.message) || String(err || 'Database error');
    const prefix = step ? `[${step}] ` : '';
    if (code === 'permission-denied') {
      const ctxStr = context ? ` (${context})` : '';
      return `${prefix}Permission denied: ${msg}${ctxStr}. If rules were recently updated, ensure the latest firestore.rules are published in Firebase Console.`;
    }
    if (code === 'failed-precondition') {
      return `${prefix}Firestore precondition failed (index or state mismatch): ${msg}`;
    }
    return `${prefix}${msg}`;
  }

  async function logAudit(action, category, targetUid, details) {
    if (!ctx.db || !ctx.user) return;
    try {
      await ctx.db.collection('audit_logs').add({
        action,
        category: category || 'general',
        actor_uid: ctx.user.uid,
        actor_email: ctx.user.email || '',
        actor_role: (ctx.profile && ctx.profile.role) || null,
        target_uid: targetUid || null,
        details: details || {},
        created_at: firebase.firestore.FieldValue.serverTimestamp()
      });
    } catch (err) {
      console.warn('Audit log write failed:', err);
    }
  }

  async function uploadFile(storagePath, file) {
    if (!file) return { url: '', name: '' };
    const maxMb = Number((ctx.config.governance && ctx.config.governance.maxUploadMb) || 10);
    if (file.size > maxMb * 1024 * 1024) {
      throw new Error(`File exceeds maximum allowed size (${maxMb} MB).`);
    }
    const allowed = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
    const lowerName = (file.name || '').toLowerCase();
    const mime = file.type || (
      lowerName.endsWith('.pdf') ? 'application/pdf' :
      lowerName.endsWith('.png') ? 'image/png' :
      lowerName.endsWith('.webp') ? 'image/webp' :
      (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) ? 'image/jpeg' :
      'application/octet-stream'
    );
    if (!allowed.includes(mime)) {
      throw new Error('Only PDF, PNG, JPG, and WebP files are allowed.');
    }

    const supaCfg = (ctx.config && ctx.config.supabaseStorage) || {};
    if (supaCfg.enabled && supaCfg.functionUrl) {
      if (!ctx.user || typeof ctx.user.getIdToken !== 'function') {
        throw new Error('Please sign in before uploading documents.');
      }
      const token = await ctx.user.getIdToken();
      const form = new FormData();
      form.append('folder', storagePath);
      form.append('file', new Blob([file], { type: mime }), file.name);
      const res = await fetch(supaCfg.functionUrl, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.fileUrl) {
        throw new Error(data.error || `Supabase Storage upload failed (HTTP ${res.status}).`);
      }
      return { url: data.fileUrl, signedUrl: data.signedUrl, path: data.path, name: file.name };
    }

    if (!ctx.storage) throw new Error('Storage is not configured.');
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const ref = ctx.storage.ref(`${storagePath}/${Date.now()}_${safeName}`);
    await ref.put(file, { contentType: mime });
    const url = await ref.getDownloadURL();
    return { url, name: file.name };
  }

  function extractSupabaseStoragePath(rawUrl) {
    const cleaned = safeUrl(rawUrl);
    if (!cleaned) return '';
    try {
      const parsed = new URL(cleaned);
      if (parsed.pathname.includes('/functions/v1/edugm-storage')) {
        return parsed.searchParams.get('path') || '';
      }
    } catch (_) {}
    return '';
  }

  async function resolveDocumentUrl(rawUrl) {
    const cleaned = safeUrl(rawUrl);
    if (!cleaned) return '';
    const storagePath = extractSupabaseStoragePath(cleaned);
    if (!storagePath) return cleaned;
    const supaCfg = (ctx.config && ctx.config.supabaseStorage) || {};
    if (!supaCfg.functionUrl || !ctx.user) return cleaned;
    const token = await ctx.user.getIdToken();
    const res = await fetch(supaCfg.functionUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ path: storagePath })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.signedUrl) {
      throw new Error(data.error || 'Could not generate secure document URL.');
    }
    return data.signedUrl;
  }

  async function openSignedDocument(rawUrl) {
    try {
      const target = await resolveDocumentUrl(rawUrl);
      if (target) window.open(target, '_blank', 'noopener');
    } catch (err) {
      showToast(err.message || 'Unable to open document.', 'error');
    }
  }

  async function callIntraFastSign(pathTemplate, method, bodyObj) {
    const signCfg = (ctx.config && ctx.config.intraFastSign) || {};
    if (!signCfg.enabled || !signCfg.apiBaseUrl) {
      throw new Error('CodeBihin Intra Fast Sign API is not enabled in funding/config.js. No signature can be fabricated.');
    }
    const base = signCfg.apiBaseUrl.replace(/\/+$/, '');
    const path = pathTemplate.startsWith('/') ? pathTemplate : '/' + pathTemplate;
    const headers = { 'Content-Type': 'application/json' };
    if (signCfg.authMode === 'bearer-id-token' && ctx.user && typeof ctx.user.getIdToken === 'function') {
      const token = await ctx.user.getIdToken();
      headers['Authorization'] = `Bearer ${token}`;
    }
    const res = await fetch(base + path, {
      method: method || 'POST',
      headers,
      body: bodyObj ? JSON.stringify(bodyObj) : undefined
    });
    const text = await res.text();
    let json = {};
    try { json = text ? JSON.parse(text) : {}; } catch (_) {
      throw new Error(`Intra Fast Sign returned non-JSON response (HTTP ${res.status}).`);
    }
    if (!res.ok) {
      throw new Error(json.error || json.message || `Intra Fast Sign error (HTTP ${res.status}).`);
    }
    return json;
  }

  function startCountdowns(container) {
    ctx.clearCountdowns();
    const tick = () => {
      const now = Date.now();
      container.querySelectorAll('[data-countdown-end]').forEach(el => {
        const endMs = Number(el.getAttribute('data-countdown-end'));
        const info = formatCountdown(endMs, now);
        el.textContent = info.ended ? 'Ended' : `⏱ ${info.text}`;
        el.className = 'countdown-pill' + (info.ended ? ' ended' : info.urgent ? ' urgent' : '');
      });
    };
    tick();
    const timer = setInterval(tick, 1000);
    ctx.countdownTimers.push(timer);
  }

  async function loadPortalSettings() {
    const defaults = (ctx.config && ctx.config.governance) || {};
    const fallback = {
      owner_default_share_pct: defaults.ownerDefaultSharePct ?? 60,
      investor_pool_max_pct: defaults.investorPoolMaxPct ?? 40,
      proposal_support_min_pct: defaults.proposalSupportMinPct ?? 30,
      owner_candidate_min_share_pct: defaults.ownerCandidateMinSharePct ?? 25,
      majority_threshold_pct: defaults.majorityThresholdPct ?? 50,
      equity_funding_target_inr: defaults.equityFundingTargetInr ?? 1000000,
      investments_frozen: false,
      withdrawals_frozen: false,
      owner_share_initial_locked: false
    };
    try {
      const snap = await ctx.db.collection('portal_settings').doc('governance').get();
      ctx.settings = snap.exists ? { ...fallback, ...snap.data() } : fallback;
    } catch (_) {
      ctx.settings = fallback;
    }
    return ctx.settings;
  }

  function getFriendlyAuthError(err) {
    const code = (err && err.code) || '';
    const map = {
      'auth/invalid-credential': 'Invalid email or password. Please verify your credentials.',
      'auth/user-not-found': 'No account found with that email address.',
      'auth/wrong-password': 'Incorrect password.',
      'auth/operation-not-allowed': 'Email/Password sign-in is disabled in Firebase Console. Enable it under Authentication → Sign-in method.',
      'auth/too-many-requests': 'Too many attempts. Please wait a few minutes and try again.',
      'auth/network-request-failed': 'Network error reaching Firebase Authentication. Check your connection.',
      'auth/email-already-in-use': 'An account with this email already exists. Please sign in instead.',
      'auth/weak-password': 'Password must be at least 6 characters.'
    };
    return map[code] || (err && err.message) || 'Authentication failed.';
  }

  function openDocumentPreviewModal(agr) {
    const rawPreview = safeUrl(agr.signed_file_url || agr.file_url);
    const origUrl = safeUrl(agr.file_url);
    const signedRaw = safeUrl(agr.signed_file_url);
    const ev = agr.verification_evidence;
    const evHtml = ev
      ? `<div class="alert alert-green mt-2"><div><strong>Verification Evidence:</strong><br><span class="mono">${escapeHtml(typeof ev === 'string' ? ev : JSON.stringify(ev))}</span></div></div>`
      : '';
    openModal(`Agreement: ${agr.title}`, `
      <div class="flex items-center justify-between flex-wrap gap-2 mb-2">
        <div class="flex items-center gap-1">${statusBadge(agr.fast_sign_status || 'pending')}<span class="badge badge-gray">${escapeHtml(agr.category || 'General')}</span></div>
        <div class="flex gap-1">
          ${origUrl ? `<button type="button" id="doc-open-orig" class="btn btn-secondary btn-sm">Open Original ↗</button>` : ''}
          ${signedRaw ? `<button type="button" id="doc-open-signed" class="btn btn-success btn-sm">Signed Copy ↗</button>` : ''}
        </div>
      </div>
      ${agr.description ? `<p class="text-sm text-muted mb-2">${escapeHtml(agr.description)}</p>` : ''}
      ${rawPreview ? `<div id="doc-preview-wrap"><div class="card" style="text-align:center;"><div class="spinner"></div><p class="text-xs text-muted mt-1">Loading secure document…</p></div></div>` : ''}
      ${agr.document_text ? `<div class="mt-2"><div class="kv-label mb-1">Agreement Summary / Key Clauses</div><div class="doc-text-box">${escapeHtml(agr.document_text)}</div></div>` : ''}
      ${agr.rejection_reason ? `<div class="alert alert-red mt-2"><strong>Decline Reason:</strong> ${escapeHtml(agr.rejection_reason)}</div>` : ''}
      ${evHtml}
    `, 'wide');

    const origBtn = document.getElementById('doc-open-orig');
    if (origBtn) origBtn.onclick = () => openSignedDocument(origUrl);
    const signedBtn = document.getElementById('doc-open-signed');
    if (signedBtn) signedBtn.onclick = () => openSignedDocument(signedRaw);

    const wrap = document.getElementById('doc-preview-wrap');
    if (wrap && rawPreview) {
      resolveDocumentUrl(rawPreview)
        .then(resolved => {
          if (wrap) wrap.innerHTML = `<iframe src="${escapeHtml(resolved)}" class="doc-preview-frame" title="Document preview"></iframe>`;
        })
        .catch(err => {
          if (wrap) wrap.innerHTML = `<div class="alert alert-red text-sm">Could not load preview: ${escapeHtml(err.message)}</div>`;
        });
    }
  }

  const EduGM = {
    APP_STATUSES,
    ALLEGATION_CATEGORIES,
    escapeHtml,
    safeUrl,
    formatINR,
    formatPct,
    toTimestampMs,
    formatDate,
    formatDateTime,
    toLocalInputValue,
    formatCountdown,
    statusBadge,
    renderStatusStepper,
    computeShareholdingSummary,
    calculateImpliedEquityPct,
    validateShareAllocation,
    validateRemovalFiling,
    computeProposalResult,
    computeElectionResult,
    downloadCsv,
    ctx,
    showToast,
    openModal,
    closeModal,
    confirmAction,
    renderEmptyState,
    renderAlert,
    formatDbError,
    logAudit,
    uploadFile,
    resolveDocumentUrl,
    openSignedDocument,
    callIntraFastSign,
    startCountdowns,
    loadPortalSettings,
    getFriendlyAuthError,
    openDocumentPreviewModal
  };

  root.EduGM = EduGM;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = EduGM;
  }
})(typeof window !== 'undefined' ? window : globalThis);
