/* EduGM Investor Management & Shareholder Governance Portal – App Bootstrap & Router */
(function (root) {
  'use strict';

  const E = root.EduGM;
  const cfg = root.EDUGM_CONFIG || {};
  const $ = (id) => document.getElementById(id);

  let firebaseReady = false;
  let currentTab = 'overview';
  let inviteToken = new URLSearchParams(window.location.search).get('invite') || null;
  let activeInviteData = null;
  let isSubmittingApplication = false;

  try {
    if (cfg.firebase && cfg.firebase.apiKey && !String(cfg.firebase.apiKey).startsWith('REPLACE_')) {
      firebase.initializeApp(cfg.firebase);
      E.ctx.auth = firebase.auth();
      E.ctx.db = firebase.firestore();
      E.ctx.storage = firebase.storage();
      firebaseReady = true;
    }
  } catch (err) {
    console.error('Firebase initialization error:', err);
  }

  const loadingView = $('loading-view');
  const authView = $('auth-view');
  const appView = $('application-view');
  const portalView = $('portal-view');
  const pageTitle = $('page-title');
  const pageSubtitle = $('page-subtitle');
  const pageBody = $('page-body');
  const sidebar = $('sidebar');
  const sidebarBackdrop = $('sidebar-backdrop');
  const sidebarNav = $('sidebar-nav');

  function showOnly(viewEl) {
    [loadingView, authView, appView, portalView].forEach(v => v.classList.add('hidden'));
    viewEl.classList.remove('hidden');
  }

  function closeSidebar() {
    sidebar.classList.remove('open');
    sidebarBackdrop.classList.remove('open');
  }

  $('mobile-menu-btn').addEventListener('click', () => {
    sidebar.classList.toggle('open');
    sidebarBackdrop.classList.toggle('open');
  });
  sidebarBackdrop.addEventListener('click', closeSidebar);
  $('modal-close-btn').addEventListener('click', E.closeModal);
  $('modal-backdrop').addEventListener('click', (e) => {
    if (e.target === $('modal-backdrop')) E.closeModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') E.closeModal();
  });

  // Navigation Maps
  function getNavConfig(role) {
    if (role === 'owner') {
      return [
        { section: 'Dashboard', items: [
          { id: 'overview', icon: '◻', label: 'Owner Overview', sub: 'Portfolio, pool & recent audit activity' },
          { id: 'applications', icon: '◎', label: 'Applications & Invites', sub: '9-stage verification & activation pipeline' }
        ]},
        { section: 'Capital & Legal', items: [
          { id: 'shareholding', icon: '◷', label: 'Shareholding & Pool', sub: 'Cap table, 60/40 reserve & adjustments' },
          { id: 'investments', icon: '₹', label: 'Investment Ledger', sub: 'Equity, loan, donation & reversal history' },
          { id: 'agreements', icon: '▤', label: 'Agreements & Fast Sign', sub: 'Upload & track CodeBihin Intra Fast Sign' },
          { id: 'withdrawals', icon: '⇄', label: 'Withdrawals', sub: 'Review & record manual repayments' }
        ]},
        { section: 'Governance', items: [
          { id: 'voting', icon: '✓', label: 'Voting & Governance', sub: 'Proposals, removal votes & elections' },
          { id: 'notices', icon: '◉', label: 'Notices', sub: 'Broadcast announcements to shareholders' },
          { id: 'messages', icon: '✉', label: 'Private Messages', sub: '1-to-1 threads with shareholders' }
        ]},
        { section: 'Administration', items: [
          { id: 'security', icon: '⚿', label: 'Security & Controls', sub: 'Freezes, permissions & governance rules' },
          { id: 'audit', icon: '≡', label: 'Audit Trail', sub: 'Append-only compliance history' }
        ]}
      ];
    }
    if (['investor', 'board_member'].includes(role)) {
      return [
        { section: 'My Portal', items: [
          { id: 'overview', icon: '◻', label: 'My Overview', sub: 'Verified investment, equity & checklist' },
          { id: 'investments', icon: '₹', label: 'My Investments', sub: 'Equity, loan, donation & history' },
          { id: 'agreements', icon: '▤', label: 'Agreements & Fast Sign', sub: 'Read & sign agreements securely' }
        ]},
        { section: 'Governance', items: [
          { id: 'voting', icon: '✓', label: 'Voting & Governance', sub: 'Proposals, removal votes & elections' },
          { id: 'withdrawals', icon: '⇄', label: 'Withdrawals', sub: 'Submit & track withdrawal requests' }
        ]},
        { section: 'Communication', items: [
          { id: 'notices', icon: '◉', label: 'Owner Notices', sub: 'Official portal announcements' },
          { id: 'messages', icon: '✉', label: 'Private Messages', sub: 'Direct 1-to-1 thread with Owner' },
          { id: 'profile', icon: '◔', label: 'Profile & Status', sub: 'Contact details, status & permissions' }
        ]}
      ];
    }
    return [
      { section: 'Onboarding', items: [
        { id: 'status', icon: '◎', label: 'Application Status', sub: 'Track your verification progress' }
      ]}
    ];
  }

  function findNavItem(role, tabId) {
    for (const grp of getNavConfig(role)) {
      const match = grp.items.find(i => i.id === tabId);
      if (match) return match;
    }
    return null;
  }

  function renderSidebar() {
    const role = (E.ctx.profile && E.ctx.profile.role) || 'applicant';
    const sections = getNavConfig(role);
    sidebarNav.innerHTML = sections.map(sec => `
      <div class="sidebar-section-label">${E.escapeHtml(sec.section)}</div>
      ${sec.items.map(item => `
        <button class="nav-item ${currentTab === item.id ? 'active' : ''}" data-tab="${item.id}" type="button">
          <span class="nav-item-main"><span class="nav-icon">${item.icon}</span><span>${E.escapeHtml(item.label)}</span></span>
        </button>
      `).join('')}
    `).join('');

    sidebarNav.querySelectorAll('.nav-item').forEach(btn => {
      btn.addEventListener('click', () => {
        navigate(btn.dataset.tab);
        closeSidebar();
      });
    });
  }

  function renderTopbarBadges() {
    const top = $('topbar-status');
    const s = E.ctx.settings || {};
    const pills = [];
    if (s.investments_frozen) pills.push('<span class="badge badge-red">Investments Frozen</span>');
    if (s.withdrawals_frozen) pills.push('<span class="badge badge-amber">Withdrawals Frozen</span>');
    if (E.ctx.profile && ['owner', 'board_member', 'investor'].includes(E.ctx.profile.role)) {
      pills.push(`<span class="badge badge-blue">Share: ${E.formatPct(E.ctx.profile.share_percentage || 0)}</span>`);
    }
    top.innerHTML = pills.join('');
  }

  async function navigate(tabId, subOption) {
    E.ctx.clearCountdowns();
    const role = (E.ctx.profile && E.ctx.profile.role) || 'applicant';
    const found = findNavItem(role, tabId);
    currentTab = found ? tabId : (['owner', 'board_member', 'investor'].includes(role) ? 'overview' : 'status');
    window.location.hash = currentTab;

    renderSidebar();
    renderTopbarBadges();
    const meta = findNavItem(role, currentTab);
    pageTitle.textContent = meta ? meta.label : 'Portal';
    pageSubtitle.textContent = meta ? meta.sub : '';
    pageBody.innerHTML = `<div class="card" style="text-align:center;"><div class="spinner"></div></div>`;

    try {
      if (E.ctx.profile?.account_status === 'suspended' || role === 'suspended' || role === 'removed') {
        pageTitle.textContent = role === 'removed' ? 'Shareholder Role Removed' : 'Account Suspended';
        pageBody.innerHTML = `<div class="card"><h3>${role === 'removed' ? 'Access Revoked by Governance Vote' : 'Login Temporarily Suspended'}</h3><p class="text-muted mt-1">All signed agreements, ownership history, and financial records remain permanently preserved in the portal archive.</p></div>`;
        return;
      }

      if (role === 'owner') {
        const ov = E.ownerViews;
        if (currentTab === 'overview') await ov.renderOwnerOverview(pageBody);
        else if (currentTab === 'applications') await ov.renderOwnerApplications(pageBody);
        else if (currentTab === 'shareholding') await ov.renderShareholding(pageBody);
        else if (currentTab === 'investments') await ov.renderOwnerInvestments(pageBody);
        else if (currentTab === 'agreements') await ov.renderOwnerAgreements(pageBody);
        else if (currentTab === 'withdrawals') await ov.renderOwnerWithdrawals(pageBody);
        else if (currentTab === 'voting') await E.governance.renderGovernance(pageBody, subOption);
        else if (currentTab === 'notices') await ov.renderOwnerNotices(pageBody);
        else if (currentTab === 'messages') await ov.renderOwnerMessages(pageBody);
        else if (currentTab === 'security') await ov.renderOwnerSecurity(pageBody);
        else if (currentTab === 'audit') await ov.renderAuditTrail(pageBody);
      } else if (['investor', 'board_member'].includes(role)) {
        const iv = E.investorViews;
        if (currentTab === 'overview') await iv.renderInvestorOverview(pageBody);
        else if (currentTab === 'investments') await iv.renderInvestorInvestments(pageBody);
        else if (currentTab === 'agreements') await iv.renderInvestorAgreements(pageBody);
        else if (currentTab === 'voting') await E.governance.renderGovernance(pageBody, subOption);
        else if (currentTab === 'withdrawals') await iv.renderInvestorWithdrawals(pageBody);
        else if (currentTab === 'notices') await iv.renderInvestorNotices(pageBody);
        else if (currentTab === 'messages') await iv.renderInvestorMessages(pageBody);
        else if (currentTab === 'profile') await iv.renderInvestorProfile(pageBody);
      } else {
        await E.investorViews.renderApplicantStatus(pageBody);
      }
    } catch (err) {
      console.error('View render error:', err);
      pageBody.innerHTML = `<div class="alert alert-red"><div><strong>Error loading page:</strong> ${E.escapeHtml(err.message)}</div></div>`;
    }
  }
  E.navigate = navigate;

  // =========================================================
  // INVITE LINK & APPLICATION FORM FLOW
  // =========================================================
  async function loadInviteApplicationView(token) {
    showOnly(appView);
    const badge = $('invite-badge');
    const invalidPanel = $('invite-invalid-panel');
    const form = $('investor-application-form');
    const accSec = $('app-account-section');

    const backBtn = $('invalid-back-btn');
    backBtn.textContent = 'Back to Sign In';
    backBtn.onclick = () => { inviteToken = null; showOnly(authView); };
    invalidPanel.classList.add('hidden');
    form.classList.add('hidden');
    $('application-success-panel').classList.add('hidden');
    $('app-email').readOnly = false;

    if (!firebaseReady) {
      badge.textContent = 'Offline';
      invalidPanel.classList.remove('hidden');
      $('invite-invalid-msg').textContent = 'Firebase is not configured in www/funding/config.js.';
      return;
    }

    try {
      const snap = await E.ctx.db.collection('invitations').doc(token).get();
      if (!snap.exists) {
        badge.textContent = 'Invalid Invite'; badge.className = 'badge badge-red';
        invalidPanel.classList.remove('hidden');
        $('invite-invalid-msg').textContent = 'No invitation matches this link. Please request a fresh invitation from the EduGM Owner.';
        return;
      }
      const inv = snap.data();
      if (inv.status !== 'Invitation Sent') {
        badge.textContent = inv.status; badge.className = 'badge badge-amber';
        invalidPanel.classList.remove('hidden');
        $('invite-invalid-msg').textContent = `This invitation cannot be used (current status: ${inv.status}).`;
        return;
      }
      activeInviteData = inv;
      const invitedEmail = String(inv.email || '').trim().toLowerCase();
      if (E.ctx.user && String(E.ctx.user.email || '').trim().toLowerCase() !== invitedEmail) {
        badge.textContent = 'Wrong Account Signed In';
        badge.className = 'badge badge-amber';
        invalidPanel.classList.remove('hidden');
        $('invite-invalid-msg').innerHTML = `You are currently signed in as <strong>${E.escapeHtml(E.ctx.user.email)}</strong>, which does not match this invitation (<strong>${E.escapeHtml(invitedEmail)}</strong>). Please sign out first so the invited investor can apply with their own account.`;
        backBtn.textContent = `Sign Out & Apply as ${invitedEmail}`;
        backBtn.onclick = async () => { await E.ctx.auth.signOut(); };
        return;
      }
      badge.textContent = 'Invitation Verified'; badge.className = 'badge badge-green';
      $('app-email').value = invitedEmail;
      $('app-email').readOnly = true;
      $('app-full-name').value = inv.invited_name || '';
      if (E.ctx.user) {
        accSec.classList.add('hidden');
        $('app-password').required = false;
        $('app-password-confirm').required = false;
      } else {
        accSec.classList.remove('hidden');
        $('app-password').required = true;
        $('app-password-confirm').required = true;
      }
      form.classList.remove('hidden');
    } catch (err) {
      badge.textContent = 'Error'; badge.className = 'badge badge-red';
      invalidPanel.classList.remove('hidden');
      $('invite-invalid-msg').textContent = err.message;
    }
  }

  $('investor-application-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = $('app-form-error');
    errBox.classList.add('hidden');
    const submitBtn = $('app-submit-btn');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Submitting Application…';
    isSubmittingApplication = true;
    let debugStep = 'init';
    let tokenEmailVerified = null;
    let liveInviteStatus = activeInviteData ? activeInviteData.status : 'unknown';

    try {
      if (!inviteToken) {
        throw new Error('Missing invitation token. Please open the exact invitation link sent by the EduGM Owner.');
      }
      const email = $('app-email').value.trim().toLowerCase();
      const fullName = $('app-full-name').value.trim().slice(0, 120);
      let authUser = E.ctx.user;
      let justVerifiedOrSignedIn = false;

      if (!authUser) {
        debugStep = 'auth-signup-or-signin';
        const pw = $('app-password').value;
        const pw2 = $('app-password-confirm').value;
        if (pw.length < 6) throw new Error('Password must be at least 6 characters.');
        if (pw !== pw2) throw new Error('Passwords do not match.');
        try {
          const cred = await E.ctx.auth.createUserWithEmailAndPassword(email, pw);
          authUser = cred.user;
          try { await authUser.sendEmailVerification(); } catch (_) {}
        } catch (createErr) {
          if (createErr && createErr.code === 'auth/email-already-in-use') {
            try {
              const signInCred = await E.ctx.auth.signInWithEmailAndPassword(email, pw);
              authUser = signInCred.user;
            } catch (_) {
              throw new Error('This email already exists in the portal. Enter the existing account password to reuse it, or delete the old account in Firebase Auth.');
            }
          } else {
            throw createErr;
          }
        }
        E.ctx.user = authUser;
        justVerifiedOrSignedIn = true;
      }

      debugStep = 'check-email-verified';
      await authUser.reload();
      authUser = E.ctx.auth.currentUser || authUser;
      E.ctx.user = authUser;

      const tokenRes = await authUser.getIdTokenResult(true);
      tokenEmailVerified = Boolean(tokenRes && tokenRes.claims && tokenRes.claims.email_verified === true);

      if (!authUser.emailVerified || !tokenEmailVerified) {
        if (justVerifiedOrSignedIn && !authUser.emailVerified) {
          try { await authUser.sendEmailVerification(); } catch (_) {}
        }
        errBox.textContent = `Verification email pending for ${email} (email_verified=${tokenEmailVerified}). Click the verification link in your inbox, wait 2–3 seconds, then press "Submit Application" again.`;
        errBox.classList.remove('hidden');
        submitBtn.disabled = false;
        submitBtn.textContent = 'I Verified My Email — Submit Application';
        isSubmittingApplication = false;
        return;
      }

      if (activeInviteData && String(activeInviteData.email || '').trim().toLowerCase() !== email) {
        throw new Error(`This invitation is locked to ${activeInviteData.email}.`);
      }
      if (authUser && String(authUser.email || '').trim().toLowerCase() !== email) {
        throw new Error(`You are signed in as ${authUser.email}, which does not match ${email}. Sign out and try again.`);
      }

      // Force Firestore WebChannel to drop any stale unverified JWT cached from before email verification.
      debugStep = 'refresh-firestore-token';
      try {
        await E.ctx.db.disableNetwork();
        await E.ctx.db.enableNetwork();
      } catch (_) {}

      debugStep = 'verify-invite-live';
      const invSnap = await E.ctx.db.collection('invitations').doc(inviteToken).get();
      if (!invSnap.exists) {
        throw new Error('This invitation no longer exists. Ask the Owner for a fresh invitation link.');
      }
      const invLive = invSnap.data();
      liveInviteStatus = invLive.status || 'unknown';
      if (liveInviteStatus !== 'Invitation Sent') {
        throw new Error(`This invitation cannot be submitted (current status: "${liveInviteStatus}"). Ask the Owner for a fresh invitation link.`);
      }
      if (String(invLive.email || '').trim().toLowerCase() !== email) {
        throw new Error(`Invitation email (${invLive.email}) does not match signed-in email (${email}).`);
      }

      const uid = authUser.uid;
      debugStep = 'read-user-doc';
      const existingUserDoc = await E.ctx.db.collection('users').doc(uid).get();
      if (!existingUserDoc.exists) {
        debugStep = 'create-user-doc';
        await E.ctx.db.collection('users').doc(uid).set({
          uid, email, full_name: fullName, display_name: fullName,
          role: 'applicant', account_status: 'pending',
          share_percentage: 0, verified_investment_inr: 0,
          can_invest: false, can_withdraw: false, can_vote: false, can_create_proposals: false,
          created_at: firebase.firestore.FieldValue.serverTimestamp(),
          updated_at: firebase.firestore.FieldValue.serverTimestamp()
        });
      }

      let docUrl = '';
      let docName = '';
      const file = $('app-doc').files[0];
      if (file) {
        debugStep = 'upload-kyc-file';
        const uploaded = await E.uploadFile(`applications/${uid}`, file);
        docUrl = uploaded.url;
        docName = uploaded.name;
      }

      debugStep = 'submit-application-batch';
      const batch = E.ctx.db.batch();
      const appRef = E.ctx.db.collection('applications').doc();
      batch.set(appRef, {
        invite_token: inviteToken,
        applicant_uid: uid,
        full_name: fullName,
        email,
        mobile: $('app-mobile').value.trim().slice(0, 30),
        occupation: $('app-occupation').value.trim().slice(0, 120),
        organisation: $('app-org').value.trim().slice(0, 200),
        proposed_amount_inr: Number($('app-amount').value),
        category: $('app-category').value,
        address: $('app-address').value.trim().slice(0, 500),
        source_of_funds: $('app-source').value.trim().slice(0, 1000),
        purpose: $('app-purpose').value.trim().slice(0, 2000),
        additional_info: $('app-additional').value.trim().slice(0, 3000),
        document_url: docUrl,
        document_name: docName.slice(0, 255),
        terms_accepted: $('app-terms').checked,
        status: 'Application Submitted',
        payment_verified: false,
        assigned_equity_pct: 0,
        created_at: firebase.firestore.FieldValue.serverTimestamp(),
        updated_at: firebase.firestore.FieldValue.serverTimestamp()
      });
      batch.update(E.ctx.db.collection('invitations').doc(inviteToken), {
        status: 'Application Submitted',
        applicant_uid: uid,
        application_id: appRef.id,
        submitted_at: firebase.firestore.FieldValue.serverTimestamp()
      });
      await batch.commit();

      await E.logAudit('APPLICATION_SUBMITTED', 'applications', uid, { application_id: appRef.id, category: $('app-category').value });
      $('investor-application-form').classList.add('hidden');
      $('submitted-app-id').textContent = appRef.id;
      $('application-success-panel').classList.remove('hidden');
      inviteToken = null;
      isSubmittingApplication = false;
    } catch (err) {
      isSubmittingApplication = false;
      const baseMsg = E.getFriendlyAuthError(err);
      const signedEmail = E.ctx.user ? E.ctx.user.email : 'none';
      errBox.textContent = (err && err.code === 'permission-denied')
        ? `Permission denied at step "${debugStep}": ${err.message} (signed_in=${signedEmail}, email_verified=${tokenEmailVerified}, invite=${inviteToken || 'none'}, invite_status=${liveInviteStatus}).`
        : `[${debugStep}] ${baseMsg}`;
      errBox.classList.remove('hidden');
      submitBtn.disabled = false;
      submitBtn.textContent = 'Submit Application';
    }
  });

  $('invalid-back-btn').onclick = () => { inviteToken = null; showOnly(authView); };
  $('back-to-login-btn').onclick = () => { inviteToken = null; showOnly(authView); };
  $('success-track-btn').onclick = () => { window.location.href = window.location.pathname; };

  // =========================================================
  // AUTHENTICATION HANDLERS (EMAIL/PASSWORD ONLY)
  // =========================================================
  $('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = $('auth-error');
    const infoBox = $('auth-info');
    errBox.classList.add('hidden');
    infoBox.classList.add('hidden');
    if (!firebaseReady) {
      errBox.textContent = 'Firebase is not configured yet. Update www/funding/config.js with your Web App credentials.';
      errBox.classList.remove('hidden');
      return;
    }
    const btn = $('login-submit-btn');
    btn.disabled = true; btn.textContent = 'Signing In…';
    try {
      await E.ctx.auth.signInWithEmailAndPassword($('login-email').value.trim(), $('login-password').value);
    } catch (err) {
      errBox.textContent = E.getFriendlyAuthError(err);
      errBox.classList.remove('hidden');
    } finally {
      btn.disabled = false; btn.textContent = 'Sign In';
    }
  });

  $('forgot-password-btn').onclick = () => {
    const prefill = E.escapeHtml(($('login-email').value || '').trim());
    E.openModal('Reset Password', `
      <form id="fp-form" class="flex flex-col gap-2">
        <p class="text-sm text-muted">Enter your registered email address to receive a secure password reset link.</p>
        <div id="fp-error" class="alert alert-red hidden text-sm"></div>
        <div class="form-group">
          <label for="fp-email">Email Address</label>
          <input id="fp-email" type="email" class="form-control" required autocomplete="email" placeholder="you@example.com" value="${prefill}" />
        </div>
        <div class="flex justify-end gap-2 mt-2">
          <button type="button" class="btn btn-secondary" onclick="EduGM.closeModal()">Cancel</button>
          <button id="fp-submit" type="submit" class="btn btn-primary">Send Reset Email</button>
        </div>
      </form>
    `, 'narrow');
    document.getElementById('fp-form').onsubmit = async (e) => {
      e.preventDefault();
      const fpErr = document.getElementById('fp-error');
      const fpBtn = document.getElementById('fp-submit');
      fpErr.classList.add('hidden');
      if (!firebaseReady || !E.ctx.auth) {
        fpErr.textContent = 'Firebase Authentication is not initialized.';
        fpErr.classList.remove('hidden');
        return;
      }
      const targetEmail = document.getElementById('fp-email').value.trim();
      fpBtn.disabled = true;
      fpBtn.textContent = 'Sending…';
      try {
        await E.ctx.auth.sendPasswordResetEmail(targetEmail);
        E.closeModal();
        $('auth-error').classList.add('hidden');
        $('auth-info').textContent = `Password reset email sent to ${targetEmail}. Check your inbox (and spam folder).`;
        $('auth-info').classList.remove('hidden');
        E.showToast('Password reset email sent.', 'success');
      } catch (err) {
        fpErr.textContent = E.getFriendlyAuthError(err);
        fpErr.classList.remove('hidden');
        fpBtn.disabled = false;
        fpBtn.textContent = 'Send Reset Email';
      }
    };
  };

  $('have-invite-btn').onclick = () => {
    E.openModal('Open Investor Invitation', `
      <form id="hi-form" class="flex flex-col gap-2">
        <p class="text-sm text-muted">Paste your invitation code or link sent by the EduGM Owner:</p>
        <input id="hi-code" class="form-control mono" required placeholder="Invite ID or ?invite=..." />
        <div class="flex justify-end gap-2 mt-2"><button type="submit" class="btn btn-primary">Verify Invitation</button></div>
      </form>
    `, 'narrow');
    document.getElementById('hi-form').onsubmit = (e) => {
      e.preventDefault();
      const raw = document.getElementById('hi-code').value.trim();
      const m = raw.match(/[?&]invite=([a-zA-Z0-9_-]+)/);
      inviteToken = m ? m[1] : raw;
      E.closeModal();
      loadInviteApplicationView(inviteToken);
    };
  };

  $('logout-btn').addEventListener('click', async () => {
    E.ctx.clearCountdowns();
    if (E.ctx.auth) await E.ctx.auth.signOut();
  });

  window.addEventListener('hashchange', () => {
    if (!E.ctx.user || !E.ctx.profile || inviteToken) return;
    const h = (window.location.hash || '').replace('#', '').trim();
    if (h && h !== currentTab) navigate(h);
  });

  // =========================================================
  // BOOTSTRAP
  // =========================================================
  if (!firebaseReady) {
    showOnly(authView);
    $('auth-error').textContent = 'Firebase is not configured yet. Update www/funding/config.js with your Web App apiKey and appId.';
    $('auth-error').classList.remove('hidden');
    return;
  }

  E.ctx.auth.onAuthStateChanged(async (user) => {
    E.ctx.user = user;
    if (isSubmittingApplication) return;
    if (!user) {
      E.ctx.profile = null;
      if (inviteToken) {
        await loadInviteApplicationView(inviteToken);
      } else {
        showOnly(authView);
      }
      return;
    }

    if (inviteToken) {
      await loadInviteApplicationView(inviteToken);
      return;
    }

    const bootstrapOwnerEmail = String((cfg.governance && cfg.governance.initialOwnerEmail) || '').trim().toLowerCase();

    async function tryBootstrapInitialOwner(authUser) {
      const db = E.ctx.db;
      const nowTs = firebase.firestore.FieldValue.serverTimestamp();
      const batch = db.batch();
      batch.set(db.collection('users').doc(authUser.uid), {
        uid: authUser.uid,
        email: authUser.email.toLowerCase(),
        full_name: 'EduGM Owner',
        display_name: 'EduGM Owner',
        role: 'owner',
        account_status: 'active',
        share_percentage: 60,
        verified_investment_inr: 0,
        can_invest: true,
        can_withdraw: true,
        can_vote: true,
        can_create_proposals: true,
        created_at: nowTs,
        updated_at: nowTs
      });
      batch.set(db.collection('shareholders_public').doc(authUser.uid), {
        uid: authUser.uid,
        display_name: 'EduGM Owner',
        role: 'owner',
        share_percentage: 60,
        account_status: 'active',
        eligible_owner_candidate: true,
        updated_at: nowTs
      });
      batch.set(db.collection('portal_settings').doc('governance'), {
        owner_bootstrapped: true,
        owner_default_share_pct: 60,
        investor_pool_max_pct: 40,
        proposal_support_min_pct: 30,
        removal_support_min_pct: 30,
        owner_candidate_min_share_pct: 25,
        majority_threshold_pct: 50,
        equity_funding_target_inr: Number((cfg.governance && cfg.governance.equityFundingTargetInr) || 1000000),
        investments_frozen: false,
        withdrawals_frozen: false,
        owner_share_initial_locked: false,
        updated_at: nowTs
      });
      await batch.commit();
    }

    function renderOwnerBootstrapHelper(authUser, reasonMsg, needsEmailVerify) {
      showOnly(portalView);
      pageTitle.textContent = 'Owner Setup Required';
      pageSubtitle.textContent = 'Initial one-time setup for ' + authUser.email;
      sidebarNav.innerHTML = '';
      $('user-badge-name').textContent = authUser.email;
      $('user-badge-role').textContent = 'INITIAL OWNER';
      $('user-badge-share').textContent = '60%';
      const userJson = JSON.stringify({
        uid: authUser.uid,
        email: authUser.email.toLowerCase(),
        full_name: 'EduGM Owner',
        display_name: 'EduGM Owner',
        role: 'owner',
        account_status: 'active',
        share_percentage: 60,
        verified_investment_inr: 0,
        can_invest: true,
        can_withdraw: true,
        can_vote: true,
        can_create_proposals: true
      }, null, 2);
      const pubJson = JSON.stringify({
        uid: authUser.uid,
        display_name: 'EduGM Owner',
        role: 'owner',
        share_percentage: 60,
        account_status: 'active',
        eligible_owner_candidate: true
      }, null, 2);
      pageBody.innerHTML = `
        <div class="alert alert-amber mb-2"><div><strong>One-time Owner activation pending:</strong> ${E.escapeHtml(reasonMsg)}</div></div>
        <div class="card mb-2">
          <h3>Option 1: Automatic Activation (After Email Verification &amp; Rules Deploy)</h3>
          <p class="text-sm text-muted mt-1">Once <span class="mono">firestore.rules</span> are deployed and <strong>${E.escapeHtml(authUser.email)}</strong> is verified, click below to initialize the Owner profile (60% default share).</p>
          <div class="flex flex-wrap gap-2 mt-2">
            ${needsEmailVerify ? `<button id="ob-resend-btn" class="btn btn-secondary">Send Verification Email</button>` : ''}
            <button id="ob-retry-btn" class="btn btn-primary">Activate Owner Account (60%)</button>
          </div>
        </div>
        <div class="card">
          <h3>Option 2: Set Directly in Firebase Console</h3>
          <p class="text-sm text-muted mt-1">Your Firebase Auth UID is: <span class="mono font-semibold">${E.escapeHtml(authUser.uid)}</span></p>
          <div class="form-group mt-2"><label>Document path: <span class="mono">users/${E.escapeHtml(authUser.uid)}</span></label><textarea class="form-control mono" rows="10" readonly onclick="this.select()">${E.escapeHtml(userJson)}</textarea></div>
          <div class="form-group mt-2"><label>Document path: <span class="mono">shareholders_public/${E.escapeHtml(authUser.uid)}</span></label><textarea class="form-control mono" rows="7" readonly onclick="this.select()">${E.escapeHtml(pubJson)}</textarea></div>
        </div>
      `;
      const resendBtn = document.getElementById('ob-resend-btn');
      if (resendBtn) {
        resendBtn.onclick = async () => {
          try {
            await authUser.sendEmailVerification();
            E.showToast('Verification email sent to ' + authUser.email, 'success');
          } catch (err) { E.showToast(E.getFriendlyAuthError(err), 'error'); }
        };
      }
      document.getElementById('ob-retry-btn').onclick = async () => {
        try {
          await authUser.reload();
          const refreshed = E.ctx.auth.currentUser;
          await refreshed.getIdToken(true);
          if (!refreshed.emailVerified) {
            E.showToast('Please verify ' + refreshed.email + ' via the link in your inbox first.', 'error');
            return;
          }
          await tryBootstrapInitialOwner(refreshed);
          E.showToast('Owner account initialized!', 'success');
          window.location.reload();
        } catch (err) {
          E.showToast(err.message || 'Could not initialize Owner automatically yet.', 'error');
        }
      };
    }

    try {
      const userDoc = await E.ctx.db.collection('users').doc(user.uid).get();
      if (!userDoc.exists && bootstrapOwnerEmail && String(user.email || '').toLowerCase() === bootstrapOwnerEmail) {
        if (!user.emailVerified) {
          try { await user.reload(); } catch (_) {}
          const refreshed = E.ctx.auth.currentUser || user;
          if (!refreshed.emailVerified) {
            renderOwnerBootstrapHelper(refreshed, 'Please verify your email address (admin@codebihin.in) to complete automatic one-time Owner activation, or add the Firestore doc below.', true);
            return;
          }
        }
        try {
          await user.getIdToken(true);
          await tryBootstrapInitialOwner(user);
        } catch (bootErr) {
          renderOwnerBootstrapHelper(user, bootErr.message || 'Could not write initial Owner document automatically. Deploy firestore.rules or add the documents below.', false);
          return;
        }
      }

      const freshUserDoc = userDoc.exists ? userDoc : await E.ctx.db.collection('users').doc(user.uid).get();
      E.ctx.profile = freshUserDoc.exists ? { uid: user.uid, ...freshUserDoc.data() } : { uid: user.uid, email: user.email, role: 'applicant', account_status: 'pending', share_percentage: 0 };
      if (['owner', 'board_member', 'investor'].includes(E.ctx.profile.role)) {
        await E.loadPortalSettings();
      } else {
        E.ctx.settings = {};
      }
      $('user-badge-name').textContent = E.ctx.profile.full_name || E.ctx.profile.display_name || user.email;
      $('user-badge-role').textContent = String(E.ctx.profile.role || 'applicant').replace('_', ' ').toUpperCase();
      $('user-badge-share').textContent = ['owner', 'board_member', 'investor'].includes(E.ctx.profile.role)
        ? E.formatPct(E.ctx.profile.share_percentage || 0)
        : '';

      const hashTab = (window.location.hash || '').replace('#', '').trim();
      showOnly(portalView);
      await navigate(hashTab || (E.ctx.profile.role === 'applicant' ? 'status' : 'overview'));
    } catch (err) {
      showOnly(authView);
      $('auth-error').textContent = 'Unable to load portal profile: ' + err.message;
      $('auth-error').classList.remove('hidden');
    }
  });
})(window);
