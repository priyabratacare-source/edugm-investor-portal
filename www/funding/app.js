/* EduGM Investor Management & Shareholder Governance Portal */
(() => {
  'use strict';

  const cfg = window.EDUGM_CONFIG || {};
  const gov = cfg.governance || {
    ownerDefaultSharePct: 60,
    investorPoolMaxPct: 40,
    proposalSupportMinPct: 30,
    ownerCandidateMinSharePct: 25,
    equityFundingTargetInr: 1000000
  };

  // Initialize Firebase
  let auth = null;
  let db = null;
  let storage = null;
  let firebaseReady = false;

  try {
    if (cfg.firebase && cfg.firebase.apiKey && !cfg.firebase.apiKey.startsWith('REPLACE_')) {
      firebase.initializeApp(cfg.firebase);
      auth = firebase.auth();
      db = firebase.firestore();
      storage = firebase.storage();
      firebaseReady = true;
    }
  } catch (err) {
    console.error('Firebase init error:', err);
  }

  // Application State
  const state = {
    user: null,
    profile: null,
    activeTab: 'overview',
    inviteToken: new URLSearchParams(window.location.search).get('invite') || null
  };

  // DOM Elements
  const $ = (id) => document.getElementById(id);
  const authView = $('auth-view');
  const appView = $('application-view');
  const portalView = $('portal-view');
  const pageBody = $('page-body');
  const pageTitle = $('page-title');
  const sidebarNav = $('sidebar-nav');
  const modalBackdrop = $('modal-backdrop');
  const modalTitle = $('modal-title');
  const modalBody = $('modal-body');

  function showToast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    setTimeout(() => t.classList.add('hidden'), 3500);
  }

  function openModal(title, html) {
    modalTitle.textContent = title;
    modalBody.innerHTML = html;
    modalBackdrop.classList.remove('hidden');
  }

  function closeModal() {
    modalBackdrop.classList.add('hidden');
    modalBody.innerHTML = '';
  }

  $('modal-close-btn').addEventListener('click', closeModal);
  modalBackdrop.addEventListener('click', (e) => {
    if (e.target === modalBackdrop) closeModal();
  });

  $('mobile-menu-btn').addEventListener('click', () => {
    $('sidebar').classList.toggle('open');
  });

  function formatINR(n) {
    return '₹' + Number(n || 0).toLocaleString('en-IN');
  }

  function statusBadge(status) {
    const s = String(status || '').toLowerCase();
    if (['account activated', 'investment verified', 'active', 'signed', 'approved', 'passed', 'repaid'].includes(s)) {
      return `<span class="badge badge-green">${status}</span>`;
    }
    if (['rejected', 'suspended', 'frozen', 'expired'].includes(s)) {
      return `<span class="badge badge-red">${status}</span>`;
    }
    if (['under investigation', 'additional information required', 'pending', 'investment pending', 'gathering_support'].includes(s)) {
      return `<span class="badge badge-amber">${status}</span>`;
    }
    return `<span class="badge badge-blue">${status}</span>`;
  }

  async function logAudit(action, targetUid, details) {
    if (!db || !state.user) return;
    await db.collection('audit_logs').add({
      action,
      actor_uid: state.user.uid,
      actor_email: state.user.email || '',
      target_uid: targetUid || null,
      details: details || {},
      created_at: firebase.firestore.FieldValue.serverTimestamp()
    });
  }

  // Handle Invite Link View
  function showApplicationFormIfInvited() {
    if (state.inviteToken) {
      authView.classList.add('hidden');
      portalView.classList.add('hidden');
      appView.classList.remove('hidden');
    }
  }

  $('back-to-login-btn').addEventListener('click', () => {
    appView.classList.add('hidden');
    authView.classList.remove('hidden');
  });

  // Submit Investor Application (Never grants investor privileges)
  $('investor-application-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!firebaseReady) {
      showToast('Configure Firebase in funding/config.js to submit applications.');
      return;
    }
    try {
      let docUrl = '';
      const file = $('app-doc').files[0];
      if (file && storage) {
        const ref = storage.ref(`applications/${Date.now()}_${file.name}`);
        await ref.put(file);
        docUrl = await ref.getDownloadURL();
      }

      const payload = {
        invite_token: state.inviteToken || '',
        applicant_uid: state.user ? state.user.uid : null,
        full_name: $('app-full-name').value.trim(),
        email: $('app-email').value.trim().toLowerCase(),
        mobile: $('app-mobile').value.trim(),
        occupation: $('app-occupation').value.trim(),
        organisation: $('app-org').value.trim(),
        proposed_amount_inr: Number($('app-amount').value),
        category: $('app-category').value,
        address: $('app-address').value.trim(),
        source_of_funds: $('app-source').value.trim(),
        purpose: $('app-purpose').value.trim(),
        additional_info: $('app-additional').value.trim(),
        document_url: docUrl,
        terms_accepted: $('app-terms').checked,
        status: 'Application Submitted',
        created_at: firebase.firestore.FieldValue.serverTimestamp()
      };

      await db.collection('applications').add(payload);
      if (state.inviteToken) {
        await db.collection('invitations').doc(state.inviteToken).set({
          status: 'Application Submitted',
          submitted_at: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true });
      }
      showToast('Application submitted for Owner investigation.');
      $('investor-application-form').reset();
    } catch (err) {
      showToast('Error submitting application: ' + err.message);
    }
  });

  // Auth Listeners
  $('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!firebaseReady) {
      $('auth-error').textContent = 'Firebase is not configured yet. Update www/funding/config.js with your Web App apiKey and appId.';
      $('auth-error').classList.remove('hidden');
      return;
    }
    try {
      await auth.signInWithEmailAndPassword($('login-email').value.trim(), $('login-password').value);
    } catch (err) {
      $('auth-error').textContent = err.message;
      $('auth-error').classList.remove('hidden');
    }
  });

  $('google-signin-btn').addEventListener('click', async () => {
    if (!firebaseReady) {
      $('auth-error').textContent = 'Firebase is not configured yet. Update www/funding/config.js.';
      $('auth-error').classList.remove('hidden');
      return;
    }
    try {
      const provider = new firebase.auth.GoogleAuthProvider();
      await auth.signInWithPopup(provider);
    } catch (err) {
      $('auth-error').textContent = err.message;
      $('auth-error').classList.remove('hidden');
    }
  });

  $('logout-btn').addEventListener('click', async () => {
    if (auth) await auth.signOut();
  });

  // Navigation Definition
  function getNavItems(role) {
    if (role === 'owner') {
      return [
        { id: 'overview', label: 'Owner Overview' },
        { id: 'applications', label: 'Applications & Invites' },
        { id: 'shareholding', label: 'Shareholding & Pool' },
        { id: 'agreements', label: 'Agreements & Fast Sign' },
        { id: 'voting', label: 'Voting & Governance' },
        { id: 'withdrawals', label: 'Withdrawals' },
        { id: 'security', label: 'Security & Notices' },
        { id: 'audit', label: 'Audit Trail' }
      ];
    }
    return [
      { id: 'overview', label: 'My Overview' },
      { id: 'investments', label: 'My Investments' },
      { id: 'agreements', label: 'Agreements & Fast Sign' },
      { id: 'notices', label: 'Notices & Messages' },
      { id: 'voting', label: 'Voting & Governance' },
      { id: 'withdrawals', label: 'Withdrawals' }
    ];
  }

  function renderSidebar() {
    const role = state.profile?.role || 'applicant';
    const items = getNavItems(role);
    sidebarNav.innerHTML = items.map(item => `
      <button class="nav-item ${state.activeTab === item.id ? 'active' : ''}" data-tab="${item.id}">
        ${item.label}
      </button>
    `).join('');

    sidebarNav.querySelectorAll('.nav-item').forEach(btn => {
      btn.addEventListener('click', () => {
        state.activeTab = btn.dataset.tab;
        $('sidebar').classList.remove('open');
        renderSidebar();
        renderActiveTab();
      });
    });
  }

  // Render Active Tab
  async function renderActiveTab() {
    const role = state.profile?.role || 'applicant';
    if (role === 'suspended' || state.profile?.account_status === 'suspended') {
      pageTitle.textContent = 'Account Suspended';
      pageBody.innerHTML = `<div class="card"><h3>Access Suspended</h3><p class="text-muted mt-1">Your account login is currently suspended. Your signed documents, ownership records, and financial history remain preserved.</p></div>`;
      return;
    }

    if (!['owner', 'board_member', 'investor'].includes(role)) {
      pageTitle.textContent = 'Verification Pending';
      pageBody.innerHTML = `<div class="card"><h3>Account Not Yet Activated</h3><p class="text-muted mt-1">Investor privileges are only activated after Owner investigation, payment verification, and explicit confirmation.</p></div>`;
      return;
    }

    const tab = state.activeTab;
    pageTitle.textContent = getNavItems(role).find(i => i.id === tab)?.label || 'Dashboard';

    if (role === 'owner') {
      if (tab === 'overview') await renderOwnerOverview();
      else if (tab === 'applications') await renderOwnerApplications();
      else if (tab === 'shareholding') await renderShareholding();
      else if (tab === 'agreements') await renderAgreements(true);
      else if (tab === 'voting') await renderVoting();
      else if (tab === 'withdrawals') await renderWithdrawals(true);
      else if (tab === 'security') await renderOwnerSecurity();
      else if (tab === 'audit') await renderAuditTrail();
    } else {
      if (tab === 'overview') await renderInvestorOverview();
      else if (tab === 'investments') await renderInvestorInvestments();
      else if (tab === 'agreements') await renderAgreements(false);
      else if (tab === 'notices') await renderNoticesAndMessages();
      else if (tab === 'voting') await renderVoting();
      else if (tab === 'withdrawals') await renderWithdrawals(false);
    }
  }

  // --- OWNER VIEWS ---
  async function renderOwnerOverview() {
    const [appsSnap, usersSnap, wdSnap] = await Promise.all([
      db.collection('applications').get(),
      db.collection('users').where('role', 'in', ['investor', 'board_member']).get(),
      db.collection('withdrawals').where('status', '==', 'pending').get()
    ]);

    const pendingApps = appsSnap.docs.filter(d => !['Rejected', 'Account Activated'].includes(d.data().status)).length;
    const totalInvestorShare = usersSnap.docs.reduce((sum, d) => sum + Number(d.data().share_percentage || 0), 0);

    pageBody.innerHTML = `
      <div class="stats-grid">
        <div class="card"><div class="stat-label">Owner Reserve</div><div class="stat-value">${state.profile.share_percentage ?? gov.ownerDefaultSharePct}%</div></div>
        <div class="card"><div class="stat-label">Investor Pool Allocated</div><div class="stat-value">${totalInvestorShare.toFixed(2)}% / ${gov.investorPoolMaxPct}%</div></div>
        <div class="card"><div class="stat-label">Active Shareholders</div><div class="stat-value">${usersSnap.size}</div></div>
        <div class="card"><div class="stat-label">Pending Applications</div><div class="stat-value">${pendingApps}</div></div>
        <div class="card"><div class="stat-label">Pending Withdrawals</div><div class="stat-value">${wdSnap.size}</div></div>
      </div>
      <div class="card">
        <h3>Governance &amp; Security Invariants</h3>
        <p class="text-muted mt-1">Owner default share is 60%. Investor pool is capped at 40%. Once an investor is active, Owner removal requires a formal vote with documented allegation and proof.</p>
      </div>
    `;
  }

  async function renderOwnerApplications() {
    const snap = await db.collection('applications').orderBy('created_at', 'desc').get();
    const rows = snap.docs.map(doc => {
      const d = doc.data();
      return `
        <tr>
          <td><strong>${d.full_name}</strong><br><span class="text-muted">${d.email}</span></td>
          <td>${d.category}</td>
          <td>${formatINR(d.proposed_amount_inr)}</td>
          <td>${statusBadge(d.status)}</td>
          <td><button class="btn btn-secondary btn-sm" onclick="window.__openAppModal('${doc.id}')">Review</button></td>
        </tr>
      `;
    }).join('');

    pageBody.innerHTML = `
      <div class="card mb-2 flex items-center justify-between">
        <div>
          <h3>Investor Invitations</h3>
          <p class="text-muted">Generate a unique application link for a prospective investor.</p>
        </div>
        <button id="create-invite-btn" class="btn btn-primary">+ Create Invitation</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Applicant</th><th>Category</th><th>Proposed</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="5" class="text-muted">No applications yet.</td></tr>'}</tbody>
        </table>
      </div>
    `;

    $('create-invite-btn').addEventListener('click', async () => {
      const email = prompt('Enter prospective investor email:');
      if (!email) return;
      const ref = await db.collection('invitations').add({
        email: email.trim().toLowerCase(),
        status: 'Invitation Sent',
        created_by: state.user.uid,
        created_at: firebase.firestore.FieldValue.serverTimestamp()
      });
      await logAudit('INVITATION_SENT', null, { email, invite_id: ref.id });
      const link = `${window.location.origin}${window.location.pathname}?invite=${ref.id}`;
      openModal('Invitation Created', `<p class="text-muted mb-2">Share this unique application link with ${email}:</p><input class="form-control" style="width:100%;" readonly value="${link}" onclick="this.select()" />`);
    });
  }

  window.__openAppModal = async (appId) => {
    const doc = await db.collection('applications').doc(appId).get();
    const d = doc.data();
    openModal(`Application: ${d.full_name}`, `
      <div class="text-muted mb-2">${d.email} • ${d.mobile} • ${d.occupation}</div>
      <p><strong>Address:</strong> ${d.address}</p>
      <p class="mt-1"><strong>Source of Funds:</strong> ${d.source_of_funds}</p>
      <p class="mt-1"><strong>Purpose:</strong> ${d.purpose}</p>
      ${d.document_url ? `<p class="mt-1"><a href="${d.document_url}" target="_blank">View Uploaded Document</a></p>` : ''}
      <hr class="mt-2 mb-2" style="border:none; border-top:1px solid var(--border-subtle);" />
      <form id="verify-app-form" class="flex" style="flex-direction:column; gap:0.75rem;">
        <div class="form-group">
          <label>Status</label>
          <select id="v-status" class="form-control">
            ${['Application Submitted','Under Investigation','Additional Information Required','Approved','Rejected','Investment Pending','Investment Verified','Account Activated'].map(s => `<option value="${s}" ${d.status===s?'selected':''}>${s}</option>`).join('')}
          </select>
        </div>
        <div class="form-grid">
          <div class="form-group"><label>Approved Amount (INR)</label><input id="v-amount" type="number" class="form-control" value="${d.approved_amount_inr || d.proposed_amount_inr}" /></div>
          <div class="form-group"><label>Assigned Equity %</label><input id="v-equity" type="number" step="0.01" class="form-control" value="${d.assigned_equity_pct || 0}" /></div>
        </div>
        <div class="form-group"><label>Payment / Transaction Reference</label><input id="v-ref" class="form-control" value="${d.payment_ref || ''}" /></div>
        <div class="flex gap-2 mt-2">
          <button type="submit" class="btn btn-primary">Save &amp; Update</button>
        </div>
      </form>
    `);

    $('verify-app-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const newStatus = $('v-status').value;
      const approvedAmt = Number($('v-amount').value);
      const equityPct = Number($('v-equity').value);
      const payRef = $('v-ref').value.trim();

      if (newStatus === 'Account Activated' && !payRef) {
        showToast('Payment reference is required before activating an investor account.');
        return;
      }

      await db.collection('applications').doc(appId).update({
        status: newStatus,
        approved_amount_inr: approvedAmt,
        assigned_equity_pct: equityPct,
        payment_ref: payRef,
        updated_at: firebase.firestore.FieldValue.serverTimestamp()
      });

      if (newStatus === 'Account Activated' && d.applicant_uid) {
        await db.collection('users').doc(d.applicant_uid).set({
          email: d.email,
          full_name: d.full_name,
          role: 'investor',
          account_status: 'active',
          verified_investment_inr: approvedAmt,
          share_percentage: equityPct,
          can_invest: true,
          can_withdraw: true,
          activated_at: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true });

        await db.collection('investments').add({
          investor_uid: d.applicant_uid,
          category: d.category,
          amount_inr: approvedAmt,
          equity_pct: equityPct,
          payment_ref: payRef,
          status: 'Investment Verified',
          verified_by: state.user.uid,
          created_at: firebase.firestore.FieldValue.serverTimestamp()
        });
      }

      await logAudit('APPLICATION_UPDATED', d.applicant_uid || null, { appId, newStatus, approvedAmt, equityPct });
      closeModal();
      showToast('Application updated.');
      renderOwnerApplications();
    });
  };

  async function renderShareholding() {
    const usersSnap = await db.collection('users').where('role', 'in', ['investor', 'board_member']).get();
    const activeInvestors = usersSnap.size;
    const totalInvestorShare = usersSnap.docs.reduce((sum, d) => sum + Number(d.data().share_percentage || 0), 0);

    pageBody.innerHTML = `
      <div class="card mb-2">
        <h3>Shareholding Pool</h3>
        <p class="text-muted mt-1">Owner Reserve: <strong>${state.profile.share_percentage ?? gov.ownerDefaultSharePct}%</strong> | Investor Pool: <strong>${totalInvestorShare.toFixed(2)}% / ${gov.investorPoolMaxPct}%</strong></p>
        ${activeInvestors === 0 ? `
          <form id="owner-share-form" class="flex items-center gap-2 mt-2">
            <input id="owner-share-input" type="number" step="0.1" min="1" max="100" class="form-control" value="${state.profile.share_percentage ?? gov.ownerDefaultSharePct}" />
            <button type="submit" class="btn btn-primary btn-sm">Update Owner Share (First-Time)</button>
          </form>
        ` : `<p class="text-muted mt-1">Owner share is locked while investors are active.</p>`}
      </div>
    `;

    const form = $('owner-share-form');
    if (form) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const val = Number($('owner-share-input').value);
        await db.collection('users').doc(state.user.uid).update({ share_percentage: val });
        state.profile.share_percentage = val;
        await logAudit('OWNER_SHARE_INITIAL_CHANGE', state.user.uid, { share_percentage: val });
        showToast('Owner share updated.');
        renderShareholding();
      });
    }
  }

  // --- AGREEMENTS & CODEBIHIN INTRA FAST SIGN ---
  async function renderAgreements(isOwner) {
    const q = isOwner
      ? db.collection('agreements').orderBy('created_at', 'desc')
      : db.collection('agreements').where('investor_uid', '==', state.user.uid);
    const snap = await q.get();

    const rows = snap.docs.map(doc => {
      const d = doc.data();
      return `
        <tr>
          <td><strong>${d.title}</strong></td>
          <td>${statusBadge(d.fast_sign_status || 'pending')}</td>
          <td><a href="${d.file_url}" target="_blank" class="btn btn-secondary btn-sm">Read PDF</a></td>
          <td>
            ${!isOwner && d.fast_sign_status !== 'signed'
              ? `<button class="btn btn-primary btn-sm" onclick="window.__signAgreement('${doc.id}')">Sign with Intra Fast Sign</button>`
              : `<span class="text-muted">${d.verification_evidence || '—'}</span>`}
          </td>
        </tr>
      `;
    }).join('');

    pageBody.innerHTML = `
      <div class="card mb-2">
        <h3>CodeBihin Intra Fast Sign</h3>
        <p class="text-muted">Official e-signature integration. Status: ${cfg.intraFastSign?.enabled ? '<span class="badge badge-green">Configured</span>' : '<span class="badge badge-amber">Endpoint Not Enabled in config.js</span>'}</p>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Agreement</th><th>Status</th><th>Document</th><th>Action / Evidence</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="4" class="text-muted">No agreements found.</td></tr>'}</tbody>
        </table>
      </div>
    `;
  }

  window.__signAgreement = async (agrId) => {
    if (!cfg.intraFastSign?.enabled) {
      showToast('CodeBihin Intra Fast Sign API is not enabled in funding/config.js. Cannot fabricate signature.');
      return;
    }
    try {
      const res = await fetch(`${cfg.intraFastSign.apiBaseUrl}${cfg.intraFastSign.signPath.replace('{id}', agrId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ signer_uid: state.user.uid, signer_email: state.user.email })
      });
      if (!res.ok) throw new Error('Invalid signature response from Intra Fast Sign');
      const data = await res.json();
      await db.collection('agreements').doc(agrId).update({
        fast_sign_status: 'signed',
        verification_evidence: data.verification_id || data.signature_hash,
        signed_at: firebase.firestore.FieldValue.serverTimestamp()
      });
      await logAudit('AGREEMENT_SIGNED', state.user.uid, { agrId, evidence: data.verification_id });
      showToast('Agreement signed via CodeBihin Intra Fast Sign.');
      renderAgreements(false);
    } catch (err) {
      showToast('Signing failed: ' + err.message);
    }
  };

  // --- VOTING & GOVERNANCE ---
  async function renderVoting() {
    const snap = await db.collection('proposals').orderBy('created_at', 'desc').get();
    const rows = snap.docs.map(doc => {
      const d = doc.data();
      return `
        <div class="card mb-2">
          <div class="flex items-center justify-between">
            <h4>${d.title}</h4>
            ${statusBadge(d.status)}
          </div>
          <p class="text-muted mt-1">${d.description}</p>
          <div class="mt-2 flex items-center gap-2">
            <span class="text-muted">Support: ${Number(d.supporting_share_pct || 0).toFixed(1)}% (Min ${gov.proposalSupportMinPct}%)</span>
            <button class="btn btn-primary btn-sm" onclick="window.__castVote('${doc.id}', 'yes')">Vote Yes</button>
            <button class="btn btn-secondary btn-sm" onclick="window.__castVote('${doc.id}', 'no')">Vote No</button>
          </div>
        </div>
      `;
    }).join('');

    pageBody.innerHTML = `
      <div class="card mb-2 flex items-center justify-between">
        <div><h3>Shareholder Voting &amp; Governance</h3><p class="text-muted">Share-weighted immutable ballots. Proposals require ${gov.proposalSupportMinPct}% support.</p></div>
        <button id="new-proposal-btn" class="btn btn-primary">+ New Proposal</button>
      </div>
      ${rows || '<div class="card text-muted">No proposals yet.</div>'}
    `;

    $('new-proposal-btn').addEventListener('click', async () => {
      const title = prompt('Proposal Title:');
      if (!title) return;
      const description = prompt('Proposal Description:') || '';
      await db.collection('proposals').add({
        title,
        description,
        created_by: state.user.uid,
        supporting_share_pct: Number(state.profile.share_percentage || 0),
        status: Number(state.profile.share_percentage || 0) >= gov.proposalSupportMinPct ? 'active' : 'gathering_support',
        created_at: firebase.firestore.FieldValue.serverTimestamp()
      });
      await logAudit('PROPOSAL_CREATED', null, { title });
      renderVoting();
    });
  }

  window.__castVote = async (propId, choice) => {
    try {
      await db.collection('proposals').doc(propId).collection('votes').doc(state.user.uid).set({
        choice,
        share_pct: Number(state.profile.share_percentage || 0),
        voted_at: firebase.firestore.FieldValue.serverTimestamp()
      });
      await logAudit('VOTE_CAST', propId, { choice });
      showToast('Immutable ballot recorded.');
    } catch (err) {
      showToast('Vote failed (you may have already voted): ' + err.message);
    }
  };

  // --- WITHDRAWALS ---
  async function renderWithdrawals(isOwner) {
    const q = isOwner
      ? db.collection('withdrawals').orderBy('created_at', 'desc')
      : db.collection('withdrawals').where('investor_uid', '==', state.user.uid);
    const snap = await q.get();
    const rows = snap.docs.map(doc => {
      const d = doc.data();
      return `<tr><td>${d.category}</td><td>${formatINR(d.amount_inr)}</td><td>${d.reason}</td><td>${statusBadge(d.status)}</td></tr>`;
    }).join('');

    pageBody.innerHTML = `
      ${!isOwner ? `<div class="card mb-2 flex items-center justify-between"><div><h3>Withdrawal Requests</h3></div><button id="req-wd-btn" class="btn btn-primary">+ Request Withdrawal</button></div>` : ''}
      <div class="table-wrap"><table><thead><tr><th>Category</th><th>Amount</th><th>Reason</th><th>Status</th></tr></thead><tbody>${rows || '<tr><td colspan="4" class="text-muted">No withdrawal requests.</td></tr>'}</tbody></table></div>
    `;

    const btn = $('req-wd-btn');
    if (btn) {
      btn.addEventListener('click', async () => {
        const amt = Number(prompt('Withdrawal Amount (INR):'));
        if (!amt) return;
        const reason = prompt('Reason:') || '';
        await db.collection('withdrawals').add({
          investor_uid: state.user.uid,
          category: 'Equity',
          amount_inr: amt,
          reason,
          status: 'pending',
          created_at: firebase.firestore.FieldValue.serverTimestamp()
        });
        await logAudit('WITHDRAWAL_REQUESTED', state.user.uid, { amt });
        renderWithdrawals(false);
      });
    }
  }

  // --- OWNER SECURITY & AUDIT ---
  async function renderOwnerSecurity() {
    pageBody.innerHTML = `<div class="card"><h3>Admin Security &amp; Notices</h3><p class="text-muted mt-1">Manage investor account freezes, suspensions, and broadcast notices.</p></div>`;
  }

  async function renderAuditTrail() {
    const snap = await db.collection('audit_logs').orderBy('created_at', 'desc').limit(50).get();
    const rows = snap.docs.map(doc => {
      const d = doc.data();
      return `<tr><td><strong>${d.action}</strong></td><td>${d.actor_email || d.actor_uid}</td><td><code>${JSON.stringify(d.details || {})}</code></td></tr>`;
    }).join('');
    pageBody.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Action</th><th>Actor</th><th>Details</th></tr></thead><tbody>${rows || '<tr><td colspan="3" class="text-muted">No audit logs yet.</td></tr>'}</tbody></table></div>`;
  }

  // --- INVESTOR VIEWS ---
  async function renderInvestorOverview() {
    pageBody.innerHTML = `
      <div class="stats-grid">
        <div class="card"><div class="stat-label">Account Status</div><div class="stat-value">${statusBadge(state.profile.account_status || 'active')}</div></div>
        <div class="card"><div class="stat-label">Verified Investment</div><div class="stat-value">${formatINR(state.profile.verified_investment_inr || 0)}</div></div>
        <div class="card"><div class="stat-label">Assigned Equity</div><div class="stat-value">${Number(state.profile.share_percentage || 0).toFixed(2)}%</div></div>
      </div>
    `;
  }

  async function renderInvestorInvestments() {
    const snap = await db.collection('investments').where('investor_uid', '==', state.user.uid).get();
    const rows = snap.docs.map(doc => {
      const d = doc.data();
      return `<tr><td>${d.category}</td><td>${formatINR(d.amount_inr)}</td><td>${d.equity_pct || 0}%</td><td>${d.payment_ref || '—'}</td><td>${statusBadge(d.status)}</td></tr>`;
    }).join('');
    pageBody.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Category</th><th>Amount</th><th>Equity %</th><th>Reference</th><th>Status</th></tr></thead><tbody>${rows || '<tr><td colspan="5" class="text-muted">No verified investments yet.</td></tr>'}</tbody></table></div>`;
  }

  async function renderNoticesAndMessages() {
    const snap = await db.collection('notices').orderBy('created_at', 'desc').get();
    const items = snap.docs.map(doc => {
      const d = doc.data();
      return `<div class="card mb-2"><h4>${d.title}</h4><p class="text-muted mt-1">${d.body}</p></div>`;
    }).join('');
    pageBody.innerHTML = items || '<div class="card text-muted">No notices yet.</div>';
  }

  // Boot
  showApplicationFormIfInvited();
  if (firebaseReady && auth) {
    auth.onAuthStateChanged(async (user) => {
      state.user = user;
      if (!user) {
        portalView.classList.add('hidden');
        if (!state.inviteToken) authView.classList.remove('hidden');
        return;
      }
      const userDoc = await db.collection('users').doc(user.uid).get();
      state.profile = userDoc.exists ? userDoc.data() : { role: 'applicant', account_status: 'pending' };
      $('user-badge-name').textContent = state.profile.full_name || user.email;
      $('user-badge-role').textContent = (state.profile.role || 'applicant').toUpperCase();
      authView.classList.add('hidden');
      appView.classList.add('hidden');
      portalView.classList.remove('hidden');
      renderSidebar();
      renderActiveTab();
    });
  }
})();
