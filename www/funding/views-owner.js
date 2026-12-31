/* EduGM Portal – Owner Management, Verification & Governance Control Views */
(function (root) {
  'use strict';

  const E = root.EduGM;

  async function loadOwnerSnapshotData() {
    const db = E.ctx.db;
    const [usersSnap, shSnap, appsSnap, invSnap, agrSnap, wdSnap, invtSnap] = await Promise.all([
      db.collection('users').get(),
      db.collection('shareholders_public').get(),
      db.collection('applications').get(),
      db.collection('investments').get(),
      db.collection('agreements').get(),
      db.collection('withdrawals').get(),
      db.collection('invitations').get()
    ]);
    return {
      users: usersSnap.docs.map(d => ({ uid: d.id, ...d.data() })),
      shareholdersPublic: shSnap.docs.map(d => ({ uid: d.id, ...d.data() })),
      applications: appsSnap.docs.map(d => ({ id: d.id, ...d.data() })),
      investments: invSnap.docs.map(d => ({ id: d.id, ...d.data() })),
      agreements: agrSnap.docs.map(d => ({ id: d.id, ...d.data() })),
      withdrawals: wdSnap.docs.map(d => ({ id: d.id, ...d.data() })),
      invitations: invtSnap.docs.map(d => ({ id: d.id, ...d.data() }))
    };
  }

  // 1. OWNER OVERVIEW
  async function renderOwnerOverview(body) {
    const data = await loadOwnerSnapshotData();
    const summary = E.computeShareholdingSummary(
      E.ctx.profile.share_percentage, data.shareholdersPublic, data.investments, E.ctx.settings
    );
    const pendingApps = data.applications.filter(a => !['Rejected', 'Account Activated'].includes(a.status)).length;
    const pendingWds = data.withdrawals.filter(w => ['pending', 'info_required'].includes(w.status)).length;
    const unsignedAgrs = data.agreements.filter(a => ['pending', 'sent'].includes(a.fast_sign_status || 'pending')).length;

    const auditSnap = await E.ctx.db.collection('audit_logs').orderBy('created_at', 'desc').limit(8).get().catch(() => ({ docs: [] }));
    const recentLogs = auditSnap.docs.map(d => ({ id: d.id, ...d.data() }));

    body.innerHTML = `
      ${E.ctx.settings?.investments_frozen ? E.renderAlert('Global freeze active: New investments are currently paused.', 'amber') : ''}
      ${E.ctx.settings?.withdrawals_frozen ? E.renderAlert('Global freeze active: Withdrawal requests are currently paused.', 'amber') : ''}

      <div class="stats-grid">
        <div class="card"><div class="stat-label">Owner Reserve</div><div class="stat-value">${E.formatPct(summary.ownerSharePct)}</div><div class="stat-sub">${summary.activeInvestedCount === 0 && !E.ctx.settings?.owner_share_initial_locked ? 'Editable once (no active investors)' : 'Locked (active investors or edited)'}</div></div>
        <div class="card"><div class="stat-label">Investor Pool Used</div><div class="stat-value">${E.formatPct(summary.allocatedInvestorPct)}</div><div class="stat-sub">Cap: ${summary.investorPoolMaxPct}% (${summary.remainingPoolPct.toFixed(2)}% free)</div></div>
        <div class="card"><div class="stat-label">Total Verified Raised</div><div class="stat-value">${E.formatINR(summary.totalRaisedInr)}</div><div class="stat-sub">Equity: ${E.formatINR(summary.totals.Equity)} • Loan: ${E.formatINR(summary.totals.Loan)}</div></div>
        <div class="card"><div class="stat-label">Pending Applications</div><div class="stat-value">${pendingApps}</div><div class="stat-sub">${data.invitations.filter(i => i.status === 'Invitation Sent').length} open invitation(s)</div></div>
        <div class="card"><div class="stat-label">Pending Withdrawals</div><div class="stat-value">${pendingWds}</div><div class="stat-sub">Manual verification required</div></div>
        <div class="card"><div class="stat-label">Unsigned Agreements</div><div class="stat-value">${unsignedAgrs}</div><div class="stat-sub">CodeBihin Intra Fast Sign</div></div>
      </div>

      <div class="two-col-grid mb-2">
        <div class="card">
          <div class="card-header"><h3>Ownership Structure</h3><button class="btn btn-soft btn-sm" onclick="EduGM.navigate('shareholding')">Manage Pool →</button></div>
          <div class="cap-bar">
            <div class="cap-seg-owner" style="width:${Math.min(100, summary.ownerSharePct)}%;"></div>
            <div class="cap-seg-investor" style="width:${Math.min(100, summary.allocatedInvestorPct)}%;"></div>
            <div class="cap-seg-free" style="width:${Math.min(100, summary.remainingPoolPct)}%;"></div>
          </div>
          <div class="cap-legend">
            <span><span class="cap-dot" style="background:var(--dark-blue);"></span>Owner (${E.formatPct(summary.ownerSharePct)})</span>
            <span><span class="cap-dot" style="background:var(--primary-blue);"></span>Allocated (${E.formatPct(summary.allocatedInvestorPct)})</span>
            <span><span class="cap-dot" style="background:#DCE5FE;"></span>Unallocated (${E.formatPct(summary.remainingPoolPct)})</span>
          </div>
          <div class="mt-3">
            <div class="flex justify-between text-xs font-semibold mb-1">
              <span>Equity Funding Target Progress</span>
              <span>${E.formatINR(summary.totals.Equity)} / ${E.formatINR(summary.equityFundingTargetInr)} (${summary.equityTargetProgressPct}%)</span>
            </div>
            <div class="progress-track"><div class="progress-fill" style="width:${summary.equityTargetProgressPct}%;"></div></div>
          </div>
        </div>
        <div class="card">
          <div class="card-header"><h3>Quick Actions</h3></div>
          <div class="form-grid" style="grid-template-columns:1fr 1fr;">
            <button class="btn btn-primary" id="ov-direct-add-btn">+ Add Investor Directly</button>
            <button class="btn btn-soft" onclick="EduGM.navigate('applications')">+ Invite Investor</button>
            <button class="btn btn-secondary" onclick="EduGM.navigate('agreements')">Upload Agreement</button>
            <button class="btn btn-secondary" onclick="EduGM.navigate('notices')">Send Notice</button>
            <button class="btn btn-secondary" onclick="EduGM.navigate('voting')">Open Governance</button>
            <button class="btn btn-secondary" onclick="EduGM.navigate('security')">Security Controls</button>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h3>Recent Audit Activity</h3><button class="btn btn-secondary btn-sm" onclick="EduGM.navigate('audit')">Full Audit Trail →</button></div>
        <div class="table-wrap" style="box-shadow:none; border:none;">
          <table>
            <thead><tr><th>Action</th><th>Actor</th><th>Category</th><th>Time</th></tr></thead>
            <tbody>
              ${recentLogs.map(l => `<tr><td><strong>${E.escapeHtml(l.action)}</strong></td><td class="text-xs">${E.escapeHtml(l.actor_email || l.actor_uid)}</td><td><span class="badge badge-gray">${E.escapeHtml(l.category || 'general')}</span></td><td class="text-xs text-muted">${E.formatDateTime(l.created_at)}</td></tr>`).join('')
                || `<tr><td colspan="4" class="text-muted">No audit events recorded yet.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;
    const ovAddBtn = document.getElementById('ov-direct-add-btn');
    if (ovAddBtn) ovAddBtn.onclick = () => openDirectAddInvestorModal(() => renderOwnerOverview(body));
  }

  // 2. INVITATIONS & APPLICATIONS PIPELINE
  let appSubtab = 'applications';
  async function renderOwnerApplications(body) {
    const db = E.ctx.db;
    const [appsSnap, invtSnap] = await Promise.all([
      db.collection('applications').get(),
      db.collection('invitations').get()
    ]);
    const apps = appsSnap.docs.map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => E.toTimestampMs(b.created_at) - E.toTimestampMs(a.created_at));
    const invites = invtSnap.docs.map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => E.toTimestampMs(b.created_at) - E.toTimestampMs(a.created_at));

    body.innerHTML = `
      <div class="flex items-center justify-between flex-wrap gap-2 mb-2">
        <div class="subtabs" style="margin-bottom:0;">
          <button class="subtab-btn ${appSubtab === 'applications' ? 'active' : ''}" data-apps-tab="applications">Applications (${apps.length})</button>
          <button class="subtab-btn ${appSubtab === 'invitations' ? 'active' : ''}" data-apps-tab="invitations">Invitations (${invites.length})</button>
        </div>
        <div class="flex flex-wrap gap-1">
          <button id="btn-direct-investor" class="btn btn-soft">+ Add Investor Directly</button>
          <button id="btn-new-invite" class="btn btn-primary">+ Create Investor Invitation</button>
        </div>
      </div>
      <div id="apps-panel"></div>
    `;

    body.querySelectorAll('[data-apps-tab]').forEach(btn => {
      btn.onclick = () => { appSubtab = btn.dataset.appsTab; renderOwnerApplications(body); };
    });
    document.getElementById('btn-new-invite').onclick = () => openCreateInviteModal(body);
    document.getElementById('btn-direct-investor').onclick = () => openDirectAddInvestorModal(() => renderOwnerApplications(body));

    const panel = document.getElementById('apps-panel');
    if (appSubtab === 'invitations') {
      panel.innerHTML = `
        <div class="table-wrap">
          <table>
            <thead><tr><th>Email</th><th>Invitee Name</th><th>Status</th><th>Created</th><th>Invite Link / Actions</th></tr></thead>
            <tbody>
              ${invites.map(inv => {
                const link = `${window.location.origin}${window.location.pathname}?invite=${inv.id}`;
                return `
                  <tr>
                    <td><strong>${E.escapeHtml(inv.email)}</strong></td>
                    <td>${E.escapeHtml(inv.invited_name || '—')}</td>
                    <td>${E.statusBadge(inv.status)}</td>
                    <td class="text-xs text-muted">${E.formatDateTime(inv.created_at)}</td>
                    <td>
                      <div class="flex flex-wrap gap-1">
                        <button class="btn btn-soft btn-sm" data-copy-link="${E.escapeHtml(link)}">Copy Link</button>
                        ${inv.status === 'Invitation Sent' ? `<button class="btn btn-danger btn-sm" data-revoke-inv="${inv.id}">Revoke</button>` : ''}
                      </div>
                    </td>
                  </tr>`;
              }).join('') || `<tr><td colspan="5">${E.renderEmptyState('No invitations created', 'Create an invitation to generate a unique applicant onboarding link.')}</td></tr>`}
            </tbody>
          </table>
        </div>
      `;
      panel.querySelectorAll('[data-copy-link]').forEach(b => {
        b.onclick = () => navigator.clipboard.writeText(b.dataset.copyLink).then(() => E.showToast('Invitation link copied!', 'success'));
      });
      panel.querySelectorAll('[data-revoke-inv]').forEach(b => {
        b.onclick = () => E.confirmAction({
          title: 'Revoke Invitation',
          message: 'Revoke this invitation link so it can no longer be used to submit an application?',
          confirmLabel: 'Revoke', danger: true,
          onConfirm: async () => {
            await db.collection('invitations').doc(b.dataset.revokeInv).update({ status: 'Revoked' });
            await E.logAudit('INVITATION_REVOKED', 'applications', null, { invite_id: b.dataset.revokeInv });
            await renderOwnerApplications(body);
          }
        });
      });
    } else {
      panel.innerHTML = `
        <div class="toolbar">
          <div class="toolbar-group">
            <input id="app-search" class="form-control search-input" placeholder="Search name, email, phone…" />
            <select id="app-status-filter" class="form-control" style="width:auto;">
              <option value="">All Statuses</option>
              ${E.APP_STATUSES.map(s => `<option value="${E.escapeHtml(s)}">${E.escapeHtml(s)}</option>`).join('')}
            </select>
            <select id="app-cat-filter" class="form-control" style="width:auto;">
              <option value="">All Categories</option>
              <option>Equity</option><option>Loan</option><option>Donation</option>
            </select>
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Applicant</th><th>Category</th><th>Proposed</th><th>Approved</th><th>Payment</th><th>Status</th><th>Action</th></tr></thead>
            <tbody id="app-tbody"></tbody>
          </table>
        </div>
      `;
      const tbody = document.getElementById('app-tbody');
      const draw = () => {
        const q = (document.getElementById('app-search').value || '').toLowerCase();
        const sf = document.getElementById('app-status-filter').value;
        const cf = document.getElementById('app-cat-filter').value;
        const filtered = apps.filter(a => {
          if (sf && a.status !== sf) return false;
          if (cf && a.category !== cf) return false;
          return `${a.full_name} ${a.email} ${a.mobile} ${a.organisation || ''}`.toLowerCase().includes(q);
        });
        tbody.innerHTML = filtered.map(a => `
          <tr>
            <td><strong>${E.escapeHtml(a.full_name)}</strong><div class="text-xs text-muted">${E.escapeHtml(a.email)} • ${E.escapeHtml(a.mobile)}</div></td>
            <td>${E.escapeHtml(a.category)}</td>
            <td>${E.formatINR(a.proposed_amount_inr)}</td>
            <td>${a.approved_amount_inr ? E.formatINR(a.approved_amount_inr) : '—'}</td>
            <td>${a.payment_verified ? '<span class="badge badge-green">Verified</span>' : '<span class="badge badge-gray">Unverified</span>'}</td>
            <td>${E.statusBadge(a.status)}</td>
            <td><button class="btn btn-secondary btn-sm" data-review-app="${a.id}">Review</button></td>
          </tr>`).join('') || `<tr><td colspan="7">${E.renderEmptyState('No matching applications', 'Create an invitation or adjust your filters.')}</td></tr>`;
        tbody.querySelectorAll('[data-review-app]').forEach(b => {
          b.onclick = () => openApplicationReviewModal(b.dataset.reviewApp, body);
        });
      };
      draw();
      document.getElementById('app-search').oninput = draw;
      document.getElementById('app-status-filter').onchange = draw;
      document.getElementById('app-cat-filter').onchange = draw;
    }
  }

  function openCreateInviteModal(body) {
    E.openModal('Create Investor Invitation', `
      <p class="text-sm text-muted mb-2">Generate a unique application link for a prospective investor. Receiving a link does <strong>not</strong> grant portal access.</p>
      <form id="inv-create-form" class="flex flex-col gap-2">
        <div class="form-group"><label>Invitee Email *</label><input id="ic-email" type="email" class="form-control" required /></div>
        <div class="form-group"><label>Invitee Name (Optional)</label><input id="ic-name" class="form-control" /></div>
        <div class="form-group"><label>Internal Notes (Optional)</label><textarea id="ic-notes" class="form-control" rows="2"></textarea></div>
        <div class="flex justify-end gap-2 mt-2">
          <button type="button" class="btn btn-secondary" onclick="EduGM.closeModal()">Cancel</button>
          <button type="submit" class="btn btn-primary">Generate Link</button>
        </div>
      </form>
    `);
    document.getElementById('inv-create-form').onsubmit = async (e) => {
      e.preventDefault();
      try {
        const email = document.getElementById('ic-email').value.trim().toLowerCase();
        const name = document.getElementById('ic-name').value.trim().slice(0, 120);
        const notes = document.getElementById('ic-notes').value.trim().slice(0, 2000);
        const ref = await E.ctx.db.collection('invitations').add({
          email, invited_name: name, role: 'investor', status: 'Invitation Sent',
          invited_by: E.ctx.user.uid,
          expires_at: firebase.firestore.Timestamp.fromMillis(Date.now() + 14 * 86400000),
          created_at: firebase.firestore.FieldValue.serverTimestamp()
        });
        if (notes) {
          await E.ctx.db.collection('invitations_private').doc(ref.id).set({
            invite_id: ref.id, notes, created_by: E.ctx.user.uid,
            created_at: firebase.firestore.FieldValue.serverTimestamp()
          });
        }
        await E.logAudit('INVITATION_SENT', 'applications', null, { email, invite_id: ref.id });
        const link = `${window.location.origin}${window.location.pathname}?invite=${ref.id}`;
        appSubtab = 'invitations';
        await renderOwnerApplications(body);
        E.openModal('Invitation Created', `
          <p class="text-sm text-muted mb-2">Send this unique application link to <strong>${E.escapeHtml(email)}</strong>:</p>
          <input class="form-control mono" id="new-inv-link" readonly value="${E.escapeHtml(link)}" onclick="this.select()" />
          <div class="flex justify-end gap-2 mt-3">
            <button type="button" class="btn btn-primary" onclick="navigator.clipboard.writeText(document.getElementById('new-inv-link').value); EduGM.showToast('Copied!', 'success');">Copy Link</button>
            <button type="button" class="btn btn-secondary" onclick="EduGM.closeModal()">Done</button>
          </div>
        `, 'narrow');
      } catch (err) {
        E.showToast(E.formatDbError(err, 'create-invite'), 'error');
      }
    };
  }

  async function openDirectAddInvestorModal(onDone) {
    const db = E.ctx.db;
    const shSnap = await db.collection('shareholders_public').get();
    const summary = E.computeShareholdingSummary(
      E.ctx.profile.share_percentage,
      shSnap.docs.map(d => ({ uid: d.id, ...d.data() })),
      [],
      E.ctx.settings
    );
    const minCand = Math.max(25, Number(E.ctx.settings?.owner_candidate_min_share_pct ?? 25));

    E.openModal('Add Investor Directly', `
      <div class="alert alert-blue mb-2 text-xs">
        Creates the investor's Firebase Auth login, verified profile, cap-table entry, and permanent ledger record without signing you out. Remaining Investor Pool: <strong>${summary.remainingPoolPct.toFixed(2)}% / ${summary.investorPoolMaxPct}%</strong>.
      </div>
      <div id="di-error" class="alert alert-red hidden mb-2 text-sm"></div>
      <form id="direct-inv-form" class="flex flex-col gap-2">
        <div class="form-grid">
          <div class="form-group"><label>Full Name *</label><input id="di-name" class="form-control" required maxlength="120" /></div>
          <div class="form-group"><label>Email Address *</label><input id="di-email" type="email" class="form-control" required maxlength="254" /></div>
          <div class="form-group"><label>Initial Password (min 6 chars) *</label><input id="di-pw" type="password" class="form-control" required minlength="6" placeholder="Set login password" /></div>
          <div class="form-group"><label>Organisation (Optional)</label><input id="di-org" class="form-control" maxlength="200" /></div>
        </div>
        <div class="form-grid">
          <div class="form-group"><label>Investing Amount (INR) *</label><input id="di-amt" type="number" min="1" step="0.01" class="form-control" required /></div>
          <div class="form-group"><label>Category *</label>
            <select id="di-cat" class="form-control">
              <option value="Equity">Equity</option>
              <option value="Loan">Loan</option>
              <option value="Donation">Donation</option>
            </select>
          </div>
          <div class="form-group"><label>Assigned Equity % (Max ${summary.remainingPoolPct.toFixed(2)}%)</label><input id="di-eq" type="number" min="0" max="100" step="0.01" class="form-control" value="0" /></div>
          <div class="form-group"><label>Portal Role</label>
            <select id="di-role" class="form-control">
              <option value="investor">Investor</option>
              <option value="board_member">Board Member</option>
            </select>
          </div>
        </div>
        <div class="form-group"><label>Source of Investment Funds *</label><textarea id="di-source" class="form-control" rows="2" required maxlength="800" placeholder="e.g., Business income, personal savings, bank transfer source…"></textarea></div>
        <div class="form-grid">
          <div class="form-group"><label>Payment / Receipt Reference *</label><input id="di-ref" class="form-control" required minlength="3" maxlength="128" placeholder="UTR / Bank Ref / Receipt ID" /></div>
          <div class="form-group"><label>Payment Method</label><input id="di-method" class="form-control" maxlength="80" placeholder="NEFT / RTGS / UPI / Cash" /></div>
          <div class="form-group"><label>Payment Date</label><input id="di-date" type="date" class="form-control" value="${new Date().toISOString().slice(0, 10)}" /></div>
        </div>
        <div class="form-grid">
          <div class="form-group"><label>Mobile (Optional)</label><input id="di-mobile" class="form-control" maxlength="30" /></div>
          <div class="form-group"><label>Occupation (Optional)</label><input id="di-occ" class="form-control" maxlength="120" /></div>
        </div>
        <div class="form-group"><label>Address (Optional)</label><input id="di-addr" class="form-control" maxlength="500" /></div>
        <label class="flex items-start gap-2 text-sm font-semibold mt-1">
          <input id="di-verified" type="checkbox" required style="margin-top:0.2rem;" /> I confirm the payment and source of funds are verified, and approve activating this account now.
        </label>
        <div class="flex justify-end gap-2 mt-2">
          <button type="button" class="btn btn-secondary" onclick="EduGM.closeModal()">Cancel</button>
          <button id="di-submit" type="submit" class="btn btn-primary">Create &amp; Activate Investor</button>
        </div>
      </form>
    `, 'wide');

    const amtInput = document.getElementById('di-amt');
    const catSelect = document.getElementById('di-cat');
    const eqInput = document.getElementById('di-eq');
    const syncSuggestedEquity = () => {
      if (catSelect.value !== 'Equity') {
        eqInput.value = '0';
        eqInput.disabled = true;
      } else {
        eqInput.disabled = false;
        const suggested = E.calculateImpliedEquityPct(Number(amtInput.value || 0), summary.equityFundingTargetInr, summary.investorPoolMaxPct);
        eqInput.value = String(Math.min(summary.remainingPoolPct, suggested));
      }
    };
    amtInput.oninput = syncSuggestedEquity;
    catSelect.onchange = syncSuggestedEquity;

    document.getElementById('direct-inv-form').onsubmit = async (e) => {
      e.preventDefault();
      const errBox = document.getElementById('di-error');
      errBox.classList.add('hidden');
      const submitBtn = document.getElementById('di-submit');
      submitBtn.disabled = true;
      submitBtn.textContent = 'Creating Account…';

      try {
        const name = document.getElementById('di-name').value.trim().slice(0, 120);
        const email = document.getElementById('di-email').value.trim().toLowerCase();
        const password = document.getElementById('di-pw').value;
        const org = document.getElementById('di-org').value.trim().slice(0, 200);
        const amt = Number(amtInput.value || 0);
        const cat = catSelect.value;
        const eq = cat === 'Equity' ? Number(eqInput.value || 0) : 0;
        const role = document.getElementById('di-role').value;
        const source = document.getElementById('di-source').value.trim();
        const payRef = document.getElementById('di-ref').value.trim();
        const payMethod = document.getElementById('di-method').value.trim().slice(0, 80);
        const payDate = document.getElementById('di-date').value;
        const mobile = document.getElementById('di-mobile').value.trim().slice(0, 30);
        const occ = document.getElementById('di-occ').value.trim().slice(0, 120);
        const addr = document.getElementById('di-addr').value.trim().slice(0, 500);

        if (password.length < 6) throw new Error('Password must be at least 6 characters.');
        if (amt <= 0) throw new Error('Investing amount must be greater than zero.');
        if (payRef.length < 3) throw new Error('Payment / receipt reference must be at least 3 characters.');
        if (source.length < 3) throw new Error('Please enter the source of investment funds.');
        if (cat === 'Equity' && eq > 0) {
          const check = E.validateShareAllocation(summary.allocatedInvestorPct, 0, eq, summary.investorPoolMaxPct);
          if (!check.ok) throw new Error(check.error);
        }

        // Provision Auth user via a secondary Firebase App so the Owner session stays signed in.
        const secName = 'edugm-owner-provision';
        const secApp = firebase.apps.find(a => a.name === secName) || firebase.initializeApp(E.ctx.config.firebase, secName);
        const secAuth = secApp.auth();
        await secAuth.setPersistence(firebase.auth.Auth.Persistence.NONE);

        let newUid = '';
        try {
          const cred = await secAuth.createUserWithEmailAndPassword(email, password);
          newUid = cred.user.uid;
          try { await cred.user.sendEmailVerification(); } catch (_) {}
        } finally {
          try { await secAuth.signOut(); } catch (_) {}
        }

        const nowTs = firebase.firestore.FieldValue.serverTimestamp();
        // Batch 1: create users/{uid} and shareholders_public/{uid} first so exists(userDocPath(uid)) passes for investments/share_allocations.
        const batch1 = db.batch();
        batch1.set(db.collection('users').doc(newUid), {
          uid: newUid,
          email,
          full_name: name,
          display_name: name,
          mobile,
          occupation: occ,
          organisation: org,
          address: addr,
          role,
          account_status: 'active',
          share_percentage: eq,
          verified_investment_inr: amt,
          can_invest: true,
          can_withdraw: true,
          can_vote: true,
          can_create_proposals: true,
          frozen_investments: false,
          frozen_withdrawals: false,
          notes: `Direct Owner addition. Source of funds: ${source}`.slice(0, 2000),
          activated_at: nowTs,
          created_at: nowTs,
          updated_at: nowTs
        });
        batch1.set(db.collection('shareholders_public').doc(newUid), {
          uid: newUid,
          display_name: name,
          role,
          share_percentage: eq,
          account_status: 'active',
          eligible_owner_candidate: eq >= minCand,
          updated_at: nowTs
        });
        await batch1.commit();

        // Batch 2: permanent investment ledger and share allocation history.
        const batch2 = db.batch();
        batch2.set(db.collection('investments').doc(), {
          investor_uid: newUid,
          investor_name: name,
          category: cat,
          entry_type: 'investment',
          amount_inr: amt,
          equity_pct: eq,
          payment_ref: payRef,
          payment_method: payMethod,
          payment_date: payDate,
          reason: `Direct Owner addition — Source: ${source}`.slice(0, 1000),
          status: 'Investment Verified',
          verified_by: E.ctx.user.uid,
          created_at: nowTs,
          updated_at: nowTs
        });
        if (eq > 0) {
          batch2.set(db.collection('share_allocations').doc(), {
            target_uid: newUid,
            target_name: name,
            previous_share_pct: 0,
            new_share_pct: eq,
            delta_pct: eq,
            change_type: 'equity_allocation',
            reason: `Direct Owner addition (Ref: ${payRef}, Source: ${source})`.slice(0, 1000),
            equity_funding_target_inr: summary.equityFundingTargetInr,
            actor_uid: E.ctx.user.uid,
            created_at: nowTs
          });
        }
        if (!E.ctx.settings?.owner_share_initial_locked) {
          batch2.set(db.collection('portal_settings').doc('governance'), {
            owner_share_initial_locked: true,
            owner_share_locked_at: nowTs,
            owner_share_locked_by: E.ctx.user.uid,
            updated_at: nowTs
          }, { merge: true });
        }
        await batch2.commit();
        if (E.ctx.settings) E.ctx.settings.owner_share_initial_locked = true;

        await E.logAudit('INVESTOR_DIRECTLY_ADDED', 'applications', newUid, {
          category: cat, amount_inr: amt, equity_pct: eq, payment_ref: payRef, organisation: org
        });

        E.closeModal();
        E.showToast(`Investor ${name} created & activated.`, 'success');
        if (onDone) await onDone();

        E.openModal('Investor Added & Activated', `
          <div class="alert alert-green mb-2">Created Auth login, profile, and verified investment record for <strong>${E.escapeHtml(name)}</strong> (${E.escapeHtml(email)}).</div>
          <p class="text-sm text-muted">Share these login details securely (deliver the password separately via a private channel, or tell them to use Forgot Password):</p>
          <textarea class="form-control mono mt-2" rows="6" readonly onclick="this.select()">EduGM Investor Portal – Account Activated
Portal URL: ${window.location.origin}${window.location.pathname}
Login Email: ${email}
Organisation: ${org || '—'}
Verified Investment: ${E.formatINR(amt)} (${cat})
Assigned Equity: ${eq.toFixed(2)}%
Reference: ${payRef}</textarea>
          <div class="flex justify-end mt-3"><button type="button" class="btn btn-primary" onclick="EduGM.closeModal()">Done</button></div>
        `, 'narrow');
      } catch (err) {
        errBox.textContent = E.getFriendlyAuthError(err);
        errBox.classList.remove('hidden');
        submitBtn.disabled = false;
        submitBtn.textContent = 'Create & Activate Investor';
      }
    };
  }

  async function openApplicationReviewModal(appId, body) {
    const db = E.ctx.db;
    const [appDoc, shSnap] = await Promise.all([
      db.collection('applications').doc(appId).get(),
      db.collection('shareholders_public').get()
    ]);
    const a = { id: appDoc.id, ...appDoc.data() };
    const summary = E.computeShareholdingSummary(
      E.ctx.profile.share_percentage, shSnap.docs.map(d => ({ uid: d.id, ...d.data() })), [], E.ctx.settings
    );
    const suggestedEquity = a.category === 'Equity'
      ? E.calculateImpliedEquityPct(a.approved_amount_inr || a.proposed_amount_inr, summary.equityFundingTargetInr, summary.investorPoolMaxPct)
      : 0;
    const docUrl = E.safeUrl(a.document_url);

    E.openModal(`Application Review: ${a.full_name}`, `
      ${E.renderStatusStepper(a.status)}
      <div class="kv-grid mb-2">
        <div><div class="kv-label">Email</div><div class="kv-val">${E.escapeHtml(a.email)}</div><div class="mt-1">${a.email_verified_on_submit ? '<span class="badge badge-green">Email Verified</span>' : '<span class="badge badge-amber">Email Unverified at Submit</span>'}</div></div>
        <div><div class="kv-label">Mobile</div><div class="kv-val">${E.escapeHtml(a.mobile)}</div></div>
        <div><div class="kv-label">Occupation / Org</div><div class="kv-val">${E.escapeHtml(a.occupation)}${a.organisation ? ' • ' + E.escapeHtml(a.organisation) : ''}</div></div>
        <div><div class="kv-label">Proposed</div><div class="kv-val">${E.formatINR(a.proposed_amount_inr)} (${E.escapeHtml(a.category)})</div></div>
        <div><div class="kv-label">Address</div><div class="text-sm">${E.escapeHtml(a.address)}</div></div>
        <div><div class="kv-label">Source of Funds</div><div class="text-sm">${E.escapeHtml(a.source_of_funds)}</div></div>
        <div><div class="kv-label">Purpose</div><div class="text-sm">${E.escapeHtml(a.purpose)}</div></div>
        <div><div class="kv-label">KYC Document</div><div>${docUrl ? `<button type="button" class="btn btn-soft btn-sm mt-1" onclick="EduGM.openSignedDocument('${E.escapeHtml(docUrl)}')">View Document ↗</button>` : '<span class="text-xs text-muted">None uploaded</span>'}</div></div>
      </div>
      ${a.applicant_response ? `<div class="alert alert-blue mb-2 text-sm"><strong>Applicant Follow-Up Response:</strong> ${E.escapeHtml(a.applicant_response)}</div>` : ''}

      <form id="owner-app-form" class="flex flex-col gap-2">
        <div class="form-grid">
          <div class="form-group"><label>Application Status</label>
            <select id="oa-status" class="form-control">
              ${E.APP_STATUSES.filter(s => s !== 'Account Activated').map(s => `<option value="${E.escapeHtml(s)}" ${a.status === s ? 'selected' : ''}>${E.escapeHtml(s)}</option>`).join('')}
              ${a.status === 'Account Activated' ? `<option value="Account Activated" selected>Account Activated</option>` : ''}
            </select>
          </div>
          <div class="form-group"><label>Approved Category</label>
            <select id="oa-cat" class="form-control">
              ${['Equity', 'Loan', 'Donation'].map(c => `<option ${(a.approved_category || a.category) === c ? 'selected' : ''}>${c}</option>`).join('')}
            </select>
          </div>
          <div class="form-group"><label>Approved Investment Amount (INR)</label><input id="oa-amt" type="number" min="0" step="0.01" class="form-control" value="${a.approved_amount_inr || a.proposed_amount_inr}" /></div>
          <div class="form-group"><label>Assigned Equity % (Remaining Pool: ${summary.remainingPoolPct.toFixed(2)}%)</label><input id="oa-eq" type="number" min="0" max="100" step="0.01" class="form-control" value="${a.assigned_equity_pct ?? suggestedEquity}" /></div>
        </div>
        <div class="form-grid">
          <div class="form-group"><label>Transaction / Payment Reference</label><input id="oa-ref" class="form-control" value="${E.escapeHtml(a.payment_ref || '')}" placeholder="UTR / Bank Ref / Receipt ID" /></div>
          <div class="form-group"><label>Payment Method</label><input id="oa-method" class="form-control" value="${E.escapeHtml(a.payment_method || '')}" placeholder="NEFT / RTGS / UPI / Cheque" /></div>
          <div class="form-group"><label>Payment Date</label><input id="oa-date" type="date" class="form-control" value="${E.escapeHtml(a.payment_date || '')}" /></div>
        </div>
        <label class="flex items-center gap-2 text-sm font-semibold">
          <input id="oa-verified" type="checkbox" ${a.payment_verified ? 'checked' : ''} /> Payment has been independently verified against EduGM bank records
        </label>
        <div class="form-group"><label>Message to Applicant (for Additional Information Required)</label><textarea id="oa-info-msg" class="form-control" rows="2">${E.escapeHtml(a.info_request_message || '')}</textarea></div>
        <div class="form-group"><label>Internal Owner Investigation Notes</label><textarea id="oa-notes" class="form-control" rows="2">${E.escapeHtml(a.owner_notes || '')}</textarea></div>

        <div class="alert alert-blue text-xs">
          <strong>Strict Activation Gate:</strong> Approving an application alone does <em>not</em> activate investor access. To activate, you must verify payment, enter a transaction reference, and click <strong>Confirm Payment &amp; Activate Investor</strong>.
        </div>

        <div id="oa-error" class="alert alert-red hidden text-sm"></div>
        <div class="flex items-center justify-between flex-wrap gap-2 mt-2">
          ${a.status !== 'Account Activated' ? `
            <button type="submit" id="oa-save-btn" class="btn btn-secondary">Save Investigation Update</button>
            <button type="button" id="oa-activate-btn" class="btn btn-primary">Confirm Payment &amp; Activate Investor</button>
          ` : `<span class="badge badge-green">Account Already Activated (Locked Audit Record)</span>`}
        </div>
      </form>
    `, 'wide');

    const saveChanges = async (activateNow) => {
      const errBox = document.getElementById('oa-error');
      if (errBox) errBox.classList.add('hidden');
      if (a.status === 'Account Activated') {
        E.showToast('This application is already activated and permanently locked.', 'error');
        return;
      }
      const saveBtn = document.getElementById('oa-save-btn');
      const actBtnEl = document.getElementById('oa-activate-btn');
      if (saveBtn) saveBtn.disabled = true;
      if (actBtnEl) actBtnEl.disabled = true;
      let step = 'validate-inputs';

      try {
        const status = activateNow ? 'Account Activated' : document.getElementById('oa-status').value;
        const cat = document.getElementById('oa-cat').value;
        const amt = Number(document.getElementById('oa-amt').value || 0);
        const eq = cat === 'Equity' ? Number(document.getElementById('oa-eq').value || 0) : 0;
        const payRef = document.getElementById('oa-ref').value.trim().slice(0, 128);
        const payMethod = document.getElementById('oa-method').value.trim().slice(0, 80);
        const payDate = document.getElementById('oa-date').value;
        const verified = document.getElementById('oa-verified').checked;

        if (cat === 'Equity' && eq > 0) {
          const poolCheck = E.validateShareAllocation(summary.allocatedInvestorPct, 0, eq, summary.investorPoolMaxPct);
          if (!poolCheck.ok) throw new Error(poolCheck.error);
        }
        if (activateNow) {
          if (!a.applicant_uid) throw new Error('Applicant has not created a tracking login UID yet.');
          if (!verified || payRef.length < 3 || amt <= 0) {
            throw new Error('Payment must be verified with a valid amount and transaction reference (min 3 characters) before activation.');
          }
        }

        const nowTs = firebase.firestore.FieldValue.serverTimestamp();
        const patch = {
          status, approved_category: cat, approved_amount_inr: amt, assigned_equity_pct: eq,
          payment_ref: payRef, payment_method: payMethod, payment_date: payDate,
          payment_verified: verified,
          info_request_message: document.getElementById('oa-info-msg').value.trim().slice(0, 2000),
          owner_notes: document.getElementById('oa-notes').value.trim().slice(0, 4000),
          updated_at: nowTs
        };
        if (verified && !a.verified_at) {
          patch.verified_by = E.ctx.user.uid;
          patch.verified_at = nowTs;
        }
        if (activateNow) {
          patch.activated_at = nowTs;

          // Step 1: Activate user & public directory first (omitting immutable uid/email on existing user docs).
          step = 'activate-user-profile';
          const userRef = db.collection('users').doc(a.applicant_uid);
          const existingUser = await userRef.get();
          const batch1 = db.batch();
          const minCand = Math.max(25, Number(E.ctx.settings?.owner_candidate_min_share_pct ?? 25));

          if (existingUser.exists) {
            const ex = existingUser.data();
            const safeShare = Math.max(eq, Number(ex.share_percentage || 0));
            const safeInvested = Math.max(amt, Number(ex.verified_investment_inr || 0));
            batch1.update(userRef, {
              full_name: String(a.full_name || ex.full_name || '').slice(0, 120),
              display_name: String(a.full_name || ex.display_name || '').slice(0, 120),
              mobile: String(a.mobile || ex.mobile || '').slice(0, 30),
              address: String(a.address || ex.address || '').slice(0, 500),
              occupation: String(a.occupation || ex.occupation || '').slice(0, 120),
              organisation: String(a.organisation || ex.organisation || '').slice(0, 200),
              role: 'investor',
              account_status: 'active',
              verified_investment_inr: safeInvested,
              share_percentage: safeShare,
              can_invest: true, can_withdraw: true, can_vote: true, can_create_proposals: true,
              frozen_investments: false, frozen_withdrawals: false,
              activated_at: nowTs,
              updated_at: nowTs
            });
            batch1.set(db.collection('shareholders_public').doc(a.applicant_uid), {
              uid: a.applicant_uid,
              display_name: String(a.full_name || ex.display_name || 'Investor').slice(0, 120),
              role: 'investor',
              share_percentage: safeShare,
              account_status: 'active',
              eligible_owner_candidate: safeShare >= minCand,
              updated_at: nowTs
            }, { merge: true });
          } else {
            batch1.set(userRef, {
              uid: a.applicant_uid,
              email: String(a.email || '').trim().toLowerCase(),
              full_name: String(a.full_name || '').slice(0, 120),
              display_name: String(a.full_name || '').slice(0, 120),
              mobile: String(a.mobile || '').slice(0, 30),
              address: String(a.address || '').slice(0, 500),
              occupation: String(a.occupation || '').slice(0, 120),
              organisation: String(a.organisation || '').slice(0, 200),
              role: 'investor',
              account_status: 'active',
              verified_investment_inr: amt,
              share_percentage: eq,
              can_invest: true, can_withdraw: true, can_vote: true, can_create_proposals: true,
              frozen_investments: false, frozen_withdrawals: false,
              activated_at: nowTs,
              created_at: nowTs,
              updated_at: nowTs
            });
            batch1.set(db.collection('shareholders_public').doc(a.applicant_uid), {
              uid: a.applicant_uid,
              display_name: String(a.full_name || 'Investor').slice(0, 120),
              role: 'investor',
              share_percentage: eq,
              account_status: 'active',
              eligible_owner_candidate: eq >= minCand,
              updated_at: nowTs
            });
          }
          await batch1.commit();

          // Step 2: Atomically record ledger entries and lock application as Account Activated.
          step = 'finalize-activation-batch';
          const batch2 = db.batch();
          batch2.update(db.collection('applications').doc(appId), patch);
          batch2.set(db.collection('investments').doc(), {
            investor_uid: a.applicant_uid,
            investor_name: String(a.full_name || '').slice(0, 120),
            category: cat,
            entry_type: 'investment',
            amount_inr: amt,
            equity_pct: eq,
            payment_ref: payRef,
            payment_method: payMethod,
            payment_date: payDate,
            reason: `Verified onboarding investment (Application ${appId})`.slice(0, 1000),
            application_id: appId,
            status: 'Investment Verified',
            verified_by: E.ctx.user.uid,
            created_at: nowTs,
            updated_at: nowTs
          });
          if (eq > 0) {
            batch2.set(db.collection('share_allocations').doc(), {
              target_uid: a.applicant_uid,
              target_name: String(a.full_name || '').slice(0, 120),
              previous_share_pct: 0,
              new_share_pct: eq,
              delta_pct: eq,
              change_type: 'equity_allocation',
              reason: `Initial verified equity allocation from application ${appId} (Ref: ${payRef})`.slice(0, 1000),
              equity_funding_target_inr: summary.equityFundingTargetInr,
              actor_uid: E.ctx.user.uid,
              created_at: nowTs
            });
          }
          if (!E.ctx.settings?.owner_share_initial_locked) {
            batch2.set(db.collection('portal_settings').doc('governance'), {
              owner_share_initial_locked: true,
              owner_share_locked_at: nowTs,
              owner_share_locked_by: E.ctx.user.uid,
              updated_at: nowTs
            }, { merge: true });
          }
          await batch2.commit();
          if (E.ctx.settings) E.ctx.settings.owner_share_initial_locked = true;

          await E.logAudit('INVESTOR_ACCOUNT_ACTIVATED', 'applications', a.applicant_uid, { appId, category: cat, amount_inr: amt, equity_pct: eq, payment_ref: payRef });
          E.closeModal();
          E.showToast('Investor account activated! Share login instructions below.', 'success');
          E.openModal('Investor Activated – Login Instructions', `
            <div class="alert alert-green mb-2">Account activated for <strong>${E.escapeHtml(a.full_name)}</strong> (${E.escapeHtml(a.email)}).</div>
            <p class="text-sm text-muted">Share these secure login instructions with the investor (do not send passwords via insecure channels):</p>
            <textarea class="form-control mono mt-2" rows="6" readonly onclick="this.select()">EduGM Investor Portal – Account Activated
Portal URL: ${window.location.origin}${window.location.pathname}
Login Email: ${a.email}
Verified Investment: ${E.formatINR(amt)} (${cat})
Assigned Equity: ${eq.toFixed(2)}%
Sign in with the password you created during application, or click "Forgot Password?" to set a new password.</textarea>
          `);
        } else {
          step = 'update-application';
          await db.collection('applications').doc(appId).update(patch);
          await E.logAudit('APPLICATION_UPDATED', 'applications', a.applicant_uid || null, { appId, status, amt, eq });
          E.closeModal();
          E.showToast('Application updated.', 'success');
        }
        await renderOwnerApplications(body);
      } catch (err) {
        const msg = E.formatDbError(err, step);
        if (errBox) { errBox.textContent = msg; errBox.classList.remove('hidden'); }
        E.showToast(msg, 'error');
        if (saveBtn) saveBtn.disabled = false;
        if (actBtnEl) actBtnEl.disabled = false;
      }
    };

    document.getElementById('owner-app-form').onsubmit = (e) => { e.preventDefault(); saveChanges(false); };
    const actBtn = document.getElementById('oa-activate-btn');
    if (actBtn) actBtn.onclick = () => saveChanges(true);
  }

  // 3. SHAREHOLDING & CAP TABLE
  async function renderShareholding(body) {
    const data = await loadOwnerSnapshotData();
    const s = E.computeShareholdingSummary(E.ctx.profile.share_percentage, data.shareholdersPublic, data.investments, E.ctx.settings);
    const allocSnap = await E.ctx.db.collection('share_allocations').orderBy('created_at', 'desc').limit(40).get().catch(() => ({ docs: [] }));
    const allocs = allocSnap.docs.map(d => ({ id: d.id, ...d.data() }));
    const canFirstTimeOwnerEdit = s.activeInvestedCount === 0 && !E.ctx.settings?.owner_share_initial_locked;
    const holders = data.users.filter(u => ['owner', 'board_member', 'investor'].includes(u.role));

    body.innerHTML = `
      <div class="stats-grid">
        <div class="card"><div class="stat-label">Owner / Admin Reserve</div><div class="stat-value">${E.formatPct(s.ownerSharePct)}</div><div class="stat-sub">Default: 60%</div></div>
        <div class="card"><div class="stat-label">Investor Pool Allocated</div><div class="stat-value">${E.formatPct(s.allocatedInvestorPct)}</div><div class="stat-sub">Max Cap: ${s.investorPoolMaxPct}%</div></div>
        <div class="card"><div class="stat-label">Remaining Investor Pool</div><div class="stat-value">${E.formatPct(s.remainingPoolPct)}</div><div class="stat-sub">Available for new equity</div></div>
        <div class="card"><div class="stat-label">Equity Target</div><div class="stat-value">${E.formatINR(s.equityFundingTargetInr)}</div><div class="stat-sub">${s.equityTargetProgressPct}% funded</div></div>
      </div>

      <div class="two-col-grid mb-2">
        <div class="card">
          <h3>Live Ownership Bar</h3>
          <div class="cap-bar mt-2">
            <div class="cap-seg-owner" style="width:${Math.min(100, s.ownerSharePct)}%;"></div>
            <div class="cap-seg-investor" style="width:${Math.min(100, s.allocatedInvestorPct)}%;"></div>
            <div class="cap-seg-free" style="width:${Math.min(100, s.remainingPoolPct)}%;"></div>
          </div>
          <div class="cap-legend">
            <span><span class="cap-dot" style="background:var(--dark-blue);"></span>Owner ${E.formatPct(s.ownerSharePct)}</span>
            <span><span class="cap-dot" style="background:var(--primary-blue);"></span>Investors ${E.formatPct(s.allocatedInvestorPct)}</span>
            <span><span class="cap-dot" style="background:#DCE5FE;"></span>Pool Free ${E.formatPct(s.remainingPoolPct)}</span>
          </div>
          <div class="kv-grid mt-2">
            <div><div class="kv-label">Equity Raised</div><div class="kv-val">${E.formatINR(s.totals.Equity)}</div></div>
            <div><div class="kv-label">Loan Balance</div><div class="kv-val">${E.formatINR(s.totals.Loan)}</div></div>
            <div><div class="kv-label">Donations</div><div class="kv-val">${E.formatINR(s.totals.Donation)}</div></div>
          </div>
        </div>
        <div class="card">
          <h3>First-Time Owner Share Adjustment</h3>
          ${canFirstTimeOwnerEdit ? `
            <p class="text-sm text-muted mt-1">Because <strong>zero investors are active</strong> and you have not modified it yet, you may adjust your own share percentage <strong>once</strong>.</p>
            <form id="owner-first-share-form" class="flex flex-col gap-2 mt-2">
              <div class="form-grid">
                <div class="form-group"><label>New Owner Share %</label><input id="ofs-val" type="number" min="1" max="100" step="0.1" class="form-control" value="${s.ownerSharePct}" required /></div>
                <div class="form-group"><label>Reason (Mandatory)</label><input id="ofs-reason" class="form-control" required minlength="5" placeholder="Initial reserve configuration" /></div>
              </div>
              <button type="submit" class="btn btn-primary btn-sm" style="align-self:flex-start;">Lock &amp; Save First-Time Share</button>
            </form>
          ` : `
            <div class="alert alert-blue mt-2 text-sm">Owner reserve share adjustment is <strong>locked</strong> (${s.activeInvestedCount > 0 ? `${s.activeInvestedCount} active investor(s) exist` : 'first-time adjustment already used'}). Further changes require formal governance action.</div>
          `}
        </div>
      </div>

      <div class="card mb-2">
        <div class="card-header"><h3>Shareholder Cap Table</h3><button id="sh-direct-add-btn" class="btn btn-primary btn-sm">+ Add Investor Directly</button></div>
        <div class="table-wrap" style="border:none; box-shadow:none;">
          <table>
            <thead><tr><th>Member</th><th>Role</th><th>Verified Invested</th><th>Equity Share</th><th>Implied @ Target</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              ${holders.map(u => `
                <tr>
                  <td><strong>${E.escapeHtml(u.full_name || u.display_name || u.email)}</strong><div class="text-xs text-muted">${E.escapeHtml(u.email)}</div></td>
                  <td>${E.statusBadge(u.role)}</td>
                  <td>${E.formatINR(u.verified_investment_inr || 0)}</td>
                  <td class="font-bold text-primary">${E.formatPct(u.share_percentage || 0)}</td>
                  <td class="text-xs text-muted">${u.role === 'owner' ? 'Reserve' : E.formatPct(E.calculateImpliedEquityPct(u.verified_investment_inr || 0, s.equityFundingTargetInr, s.investorPoolMaxPct))}</td>
                  <td>${E.statusBadge(u.account_status || 'active')}</td>
                  <td>${u.role !== 'owner' ? `<button class="btn btn-soft btn-sm" data-adj-uid="${u.uid}">Adjust Share</button>` : `<span class="text-xs text-muted">Protected</span>`}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h3>Ownership &amp; Allocation History (Append-Only)</h3></div>
        <div class="table-wrap" style="border:none; box-shadow:none;">
          <table>
            <thead><tr><th>Date</th><th>Member</th><th>Type</th><th>Previous → New</th><th>Delta</th><th>Reason</th></tr></thead>
            <tbody>
              ${allocs.map(al => `
                <tr>
                  <td class="text-xs">${E.formatDateTime(al.created_at)}</td>
                  <td><strong>${E.escapeHtml(al.target_name || al.target_uid)}</strong></td>
                  <td><span class="badge badge-gray">${E.escapeHtml(al.change_type)}</span></td>
                  <td>${E.formatPct(al.previous_share_pct)} → <strong>${E.formatPct(al.new_share_pct)}</strong></td>
                  <td class="${Number(al.delta_pct) >= 0 ? 'text-success' : 'text-danger'} font-semibold">${Number(al.delta_pct) >= 0 ? '+' : ''}${Number(al.delta_pct || 0).toFixed(2)}%</td>
                  <td class="text-xs">${E.escapeHtml(al.reason)}</td>
                </tr>`).join('') || `<tr><td colspan="6" class="text-muted">No share allocation events recorded yet.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;

    const shAddBtn = document.getElementById('sh-direct-add-btn');
    if (shAddBtn) shAddBtn.onclick = () => openDirectAddInvestorModal(() => renderShareholding(body));

    const ofsForm = document.getElementById('owner-first-share-form');
    if (ofsForm) {
      ofsForm.onsubmit = (e) => {
        e.preventDefault();
        const nextVal = Number(document.getElementById('ofs-val').value);
        const reason = document.getElementById('ofs-reason').value.trim();
        const poolMax = Number((100 - nextVal).toFixed(4));
        E.confirmAction({
          title: 'Confirm First-Time Owner Share Change',
          message: `Set Owner Reserve to ${nextVal}% and Investor Pool cap to ${poolMax}%? This locks permanently once saved.`,
          confirmLabel: 'Confirm & Lock',
          onConfirm: async () => {
            const db = E.ctx.db;
            const prev = Number(E.ctx.profile.share_percentage || 60);
            const batch = db.batch();
            batch.update(db.collection('users').doc(E.ctx.user.uid), { share_percentage: nextVal, updated_at: firebase.firestore.FieldValue.serverTimestamp() });
            batch.set(db.collection('shareholders_public').doc(E.ctx.user.uid), {
              uid: E.ctx.user.uid, display_name: E.ctx.profile.full_name || 'EduGM Owner',
              role: 'owner', share_percentage: nextVal, account_status: 'active',
              eligible_owner_candidate: nextVal >= 25, updated_at: firebase.firestore.FieldValue.serverTimestamp()
            }, { merge: true });
            batch.set(db.collection('share_allocations').doc(), {
              target_uid: E.ctx.user.uid, target_name: E.ctx.profile.full_name || 'EduGM Owner',
              previous_share_pct: prev, new_share_pct: nextVal, delta_pct: Number((nextVal - prev).toFixed(4)),
              change_type: 'initial_owner_adjustment', reason, actor_uid: E.ctx.user.uid,
              created_at: firebase.firestore.FieldValue.serverTimestamp()
            });
            batch.set(db.collection('portal_settings').doc('governance'), {
              owner_default_share_pct: nextVal, investor_pool_max_pct: poolMax,
              owner_share_initial_locked: true, updated_at: firebase.firestore.FieldValue.serverTimestamp()
            }, { merge: true });
            await batch.commit();
            E.ctx.profile.share_percentage = nextVal;
            await E.loadPortalSettings();
            await E.logAudit('OWNER_SHARE_INITIAL_CHANGE', 'shareholding', E.ctx.user.uid, { prev, nextVal, poolMax, reason });
            E.showToast('Owner reserve updated and locked.', 'success');
            await renderShareholding(body);
          }
        });
      };
    }

    body.querySelectorAll('[data-adj-uid]').forEach(btn => {
      const target = holders.find(u => u.uid === btn.dataset.adjUid);
      btn.onclick = () => {
        E.openModal(`Adjust Share Allocation: ${target.full_name || target.email}`, `
          <p class="text-xs text-muted mb-2">Current Pool: ${E.formatPct(s.allocatedInvestorPct)} / ${s.investorPoolMaxPct}%. Investor equity pool can never exceed the configured cap. Existing positive shares cannot be silently reduced below current balance (formal removal requires a governance vote).</p>
          <form id="adj-share-form" class="flex flex-col gap-2">
            <div class="form-group"><label>New Equity Share % (Previous: ${E.formatPct(target.share_percentage || 0)})</label><input id="as-val" type="number" step="0.01" min="${Number(target.share_percentage || 0)}" max="${s.investorPoolMaxPct}" class="form-control" required value="${Number(target.share_percentage || 0)}" /></div>
            <div class="form-group"><label>Mandatory Adjustment Reason *</label><textarea id="as-reason" class="form-control" rows="3" required minlength="5" maxlength="1000" placeholder="Document board approval, correction reference, or valuation basis…"></textarea></div>
            <div class="flex justify-end gap-2 mt-2"><button type="submit" class="btn btn-primary">Save Allocation</button></div>
          </form>
        `, 'narrow');
        document.getElementById('adj-share-form').onsubmit = async (e) => {
          e.preventDefault();
          try {
            const prev = Number(target.share_percentage || 0);
            const next = Number(document.getElementById('as-val').value);
            const reason = document.getElementById('as-reason').value.trim().slice(0, 1000);
            if (prev > 0 && next < prev) {
              throw new Error(`Existing invested share (${prev.toFixed(2)}%) cannot be reduced silently by client rules. Record formal governance approval if reducing equity.`);
            }
            const check = E.validateShareAllocation(s.allocatedInvestorPct, prev, next, s.investorPoolMaxPct);
            if (!check.ok) throw new Error(check.error);
            const db = E.ctx.db;
            const nowTs = firebase.firestore.FieldValue.serverTimestamp();
            const batch = db.batch();
            batch.update(db.collection('users').doc(target.uid), { share_percentage: next, updated_at: nowTs });
            batch.set(db.collection('shareholders_public').doc(target.uid), {
              uid: target.uid, display_name: String(target.full_name || target.display_name || 'Shareholder').slice(0, 120),
              role: target.role, share_percentage: next, account_status: target.account_status || 'active',
              eligible_owner_candidate: next >= Math.max(25, Number(E.ctx.settings?.owner_candidate_min_share_pct ?? 25)),
              updated_at: nowTs
            }, { merge: true });
            batch.set(db.collection('share_allocations').doc(), {
              target_uid: target.uid, target_name: String(target.full_name || target.email || '').slice(0, 120),
              previous_share_pct: prev, new_share_pct: next, delta_pct: Number((next - prev).toFixed(4)),
              change_type: 'manual_adjustment', reason, equity_funding_target_inr: s.equityFundingTargetInr,
              actor_uid: E.ctx.user.uid, created_at: nowTs
            });
            await batch.commit();
            await E.logAudit('SHARE_ALLOCATION_ADJUSTED', 'shareholding', target.uid, { prev, next, reason });
            E.closeModal();
            E.showToast('Share allocation updated with audit entry.', 'success');
            await renderShareholding(body);
          } catch (err) {
            E.showToast(E.formatDbError(err, 'adjust-share'), 'error');
          }
        };
      };
    });
  }

  // 4. INVESTMENT LEDGER (SEPARATED EQUITY/LOAN/DONATION + REVERSALS)
  let ledgerFilter = 'All';
  async function renderOwnerInvestments(body) {
    const db = E.ctx.db;
    const [invSnap, usersSnap] = await Promise.all([
      db.collection('investments').get(),
      db.collection('users').get()
    ]);
    const list = invSnap.docs.map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => E.toTimestampMs(b.created_at) - E.toTimestampMs(a.created_at));
    const investors = usersSnap.docs.map(d => ({ uid: d.id, ...d.data() })).filter(u => ['investor', 'board_member'].includes(u.role));

    body.innerHTML = `
      <div class="flex items-center justify-between flex-wrap gap-2 mb-2">
        <div class="subtabs" style="margin-bottom:0;">
          ${['All', 'Equity', 'Loan', 'Donation', 'Reversals'].map(t => `<button class="subtab-btn ${ledgerFilter === t ? 'active' : ''}" data-lf="${t}">${t}</button>`).join('')}
        </div>
        <div class="flex gap-1">
          <button id="exp-ledger-csv" class="btn btn-secondary btn-sm">Export CSV</button>
          <button id="add-correction-btn" class="btn btn-soft btn-sm">+ Correction / Reversal</button>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Date</th><th>Investor</th><th>Type</th><th>Category</th><th>Amount (INR)</th><th>Equity %</th><th>Ref</th><th>Status</th><th>Reason</th></tr></thead>
          <tbody id="ledger-tbody"></tbody>
        </table>
      </div>
    `;

    const draw = () => {
      const filtered = list.filter(i => {
        if (ledgerFilter === 'All') return true;
        if (ledgerFilter === 'Reversals') return ['reversal', 'correction', 'repayment'].includes(i.entry_type);
        return i.category === ledgerFilter;
      });
      document.getElementById('ledger-tbody').innerHTML = filtered.map(i => `
        <tr>
          <td class="text-xs">${E.formatDate(i.payment_date || i.created_at)}</td>
          <td><strong>${E.escapeHtml(i.investor_name || i.investor_uid)}</strong></td>
          <td><span class="badge badge-gray">${E.escapeHtml(i.entry_type || 'investment')}</span></td>
          <td>${E.escapeHtml(i.category)}</td>
          <td class="font-semibold ${Number(i.amount_inr) < 0 ? 'text-danger' : ''}">${E.formatINR(i.amount_inr)}</td>
          <td>${i.equity_pct ? E.formatPct(i.equity_pct) : '—'}</td>
          <td class="mono">${E.escapeHtml(i.payment_ref || '—')}</td>
          <td>${E.statusBadge(i.status)}</td>
          <td class="text-xs text-muted">${E.escapeHtml(i.reason || '—')}</td>
        </tr>`).join('') || `<tr><td colspan="9">${E.renderEmptyState('No ledger entries', 'Verified investments, corrections, and repayments appear permanently here.')}</td></tr>`;
    };
    draw();

    body.querySelectorAll('[data-lf]').forEach(b => { b.onclick = () => { ledgerFilter = b.dataset.lf; renderOwnerInvestments(body); }; });
    document.getElementById('exp-ledger-csv').onclick = () => {
      E.downloadCsv('edugm_investment_ledger.csv', ['Date', 'Investor', 'Type', 'Category', 'Amount INR', 'Equity %', 'Reference', 'Status', 'Reason'],
        list.map(i => [E.formatDate(i.payment_date || i.created_at), i.investor_name || i.investor_uid, i.entry_type || 'investment', i.category, i.amount_inr, i.equity_pct || 0, i.payment_ref || '', i.status, i.reason || '']));
    };
    document.getElementById('add-correction-btn').onclick = () => {
      if (!investors.length) { E.showToast('No active investors yet.', 'error'); return; }
      E.openModal('Record Correction / Reversal Entry', `
        <div class="alert alert-blue mb-2 text-xs">Financial records are never deleted. Corrections and reversals append a new auditable ledger entry.</div>
        <form id="corr-form" class="flex flex-col gap-2">
          <div class="form-group"><label>Investor *</label><select id="cf-uid" class="form-control">${investors.map(u => `<option value="${u.uid}" data-name="${E.escapeHtml(u.full_name || u.email)}">${E.escapeHtml(u.full_name || u.email)}</option>`).join('')}</select></div>
          <div class="form-grid">
            <div class="form-group"><label>Entry Type</label><select id="cf-type" class="form-control"><option value="correction">correction</option><option value="reversal">reversal</option></select></div>
            <div class="form-group"><label>Category</label><select id="cf-cat" class="form-control"><option>Equity</option><option>Loan</option><option>Donation</option></select></div>
          </div>
          <div class="form-grid">
            <div class="form-group"><label>Signed Amount (non-zero; negative for reversal)</label><input id="cf-amt" type="number" step="0.01" class="form-control" required /></div>
            <div class="form-group"><label>Reference</label><input id="cf-ref" class="form-control" maxlength="128" required /></div>
          </div>
          <div class="form-group"><label>Mandatory Reason *</label><textarea id="cf-reason" class="form-control" rows="3" required minlength="8" maxlength="1000"></textarea></div>
          <div class="flex justify-end gap-2 mt-2"><button type="submit" class="btn btn-primary">Append Ledger Entry</button></div>
        </form>
      `);
      document.getElementById('corr-form').onsubmit = async (e) => {
        e.preventDefault();
        try {
          const sel = document.getElementById('cf-uid');
          const uid = sel.value;
          const name = String(sel.options[sel.selectedIndex].dataset.name || '').slice(0, 120);
          const entryType = document.getElementById('cf-type').value;
          const amt = Number(document.getElementById('cf-amt').value);
          if (!amt || Number.isNaN(amt)) throw new Error('Amount cannot be zero.');
          const cat = document.getElementById('cf-cat').value;
          const reason = document.getElementById('cf-reason').value.trim().slice(0, 1000);
          if (reason.length < 5) throw new Error('Reason must be at least 5 characters.');
          await db.collection('investments').add({
            investor_uid: uid, investor_name: name, category: cat, entry_type: entryType,
            amount_inr: amt, equity_pct: 0, payment_ref: document.getElementById('cf-ref').value.trim().slice(0, 128),
            reason, status: entryType === 'reversal' ? 'Reversed' : 'Correction',
            verified_by: E.ctx.user.uid, created_at: firebase.firestore.FieldValue.serverTimestamp(),
            updated_at: firebase.firestore.FieldValue.serverTimestamp()
          });
          await E.logAudit(`LEDGER_${entryType.toUpperCase()}`, 'finance', uid, { cat, amt, reason });
          E.closeModal();
          E.showToast('Audit correction entry recorded.', 'success');
          await renderOwnerInvestments(body);
        } catch (err) {
          E.showToast(E.formatDbError(err, 'ledger-correction'), 'error');
        }
      };
    };
  }

  // 5. AGREEMENTS & CODEBIHIN INTRA FAST SIGN (OWNER)
  async function renderOwnerAgreements(body) {
    const db = E.ctx.db;
    const signCfg = (E.ctx.config && E.ctx.config.intraFastSign) || {};
    const [agrSnap, usersSnap] = await Promise.all([
      db.collection('agreements').get(),
      db.collection('users').get()
    ]);
    const list = agrSnap.docs.map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => E.toTimestampMs(b.created_at) - E.toTimestampMs(a.created_at));
    const investors = usersSnap.docs.map(d => ({ uid: d.id, ...d.data() })).filter(u => ['investor', 'board_member', 'applicant'].includes(u.role));

    body.innerHTML = `
      <div class="card mb-2 flex items-center justify-between flex-wrap gap-2">
        <div>
          <h3>Agreements &amp; CodeBihin Intra Fast Sign</h3>
          <p class="text-sm text-muted">Upload agreement templates anytime or assign directly to specific investors. Status: ${signCfg.enabled ? '<span class="badge badge-green">API Enabled</span>' : '<span class="badge badge-amber">API Disabled in config.js</span>'}</p>
        </div>
        <button id="upload-agr-btn" class="btn btn-primary">+ Upload Agreement</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Agreement</th><th>Assigned To</th><th>Category</th><th>Status</th><th>Evidence</th><th>Actions</th></tr></thead>
          <tbody>
            ${list.map(a => {
              const isTemplate = a.investor_uid === 'TEMPLATE';
              return `
              <tr>
                <td><strong>${E.escapeHtml(a.title)}</strong><div class="text-xs text-muted">${E.formatDate(a.created_at)}</div></td>
                <td>${isTemplate ? '<span class="badge badge-gray">Template / Unassigned</span>' : E.escapeHtml(a.investor_name || a.investor_uid)}</td>
                <td>${E.escapeHtml(a.category || 'General')}</td>
                <td>${isTemplate ? '<span class="badge badge-blue">Template</span>' : E.statusBadge(a.fast_sign_status || 'pending')}</td>
                <td class="mono text-xs">${a.verification_evidence ? E.escapeHtml(typeof a.verification_evidence === 'string' ? a.verification_evidence.slice(0, 24) : 'Verified') : '—'}</td>
                <td>
                  <div class="flex flex-wrap gap-1">
                    <button class="btn btn-secondary btn-sm" data-read-agr="${a.id}">View</button>
                    ${isTemplate ? `<button class="btn btn-soft btn-sm" data-assign-tpl="${a.id}">Assign to Investor</button>` : ''}
                    ${!isTemplate && signCfg.enabled && a.fast_sign_status === 'pending' ? `<button class="btn btn-soft btn-sm" data-send-agr="${a.id}">Send Fast Sign</button>` : ''}
                  </div>
                </td>
              </tr>`;
            }).join('') || `<tr><td colspan="6">${E.renderEmptyState('No agreements uploaded', 'Upload an agreement PDF template or assign it to an investor.')}</td></tr>`}
          </tbody>
        </table>
      </div>
    `;

    body.querySelectorAll('[data-read-agr]').forEach(btn => {
      btn.onclick = () => E.openDocumentPreviewModal(list.find(x => x.id === btn.dataset.readAgr));
    });
    body.querySelectorAll('[data-assign-tpl]').forEach(btn => {
      const tpl = list.find(x => x.id === btn.dataset.assignTpl);
      btn.onclick = () => {
        if (!investors.length) {
          E.showToast('No investor or applicant accounts exist yet. Invite an investor first, then assign this template.', 'error');
          return;
        }
        E.openModal(`Assign Template: ${tpl.title}`, `
          <p class="text-sm text-muted mb-2">Creates an individual pending agreement copy for the selected user. The master template remains unchanged.</p>
          <form id="tpl-assign-form" class="flex flex-col gap-2">
            <div class="form-group">
              <label>Select Recipient *</label>
              <select id="ta-uid" class="form-control">
                ${investors.map(u => `<option value="${E.escapeHtml(u.uid)}" data-name="${E.escapeHtml(u.full_name || u.email)}">${E.escapeHtml(u.full_name || u.email)} (${E.escapeHtml(u.role)})</option>`).join('')}
              </select>
            </div>
            <div class="flex justify-end gap-2 mt-2">
              <button type="button" class="btn btn-secondary" onclick="EduGM.closeModal()">Cancel</button>
              <button type="submit" class="btn btn-primary" id="ta-submit">Assign Copy</button>
            </div>
          </form>
        `, 'narrow');
        document.getElementById('tpl-assign-form').onsubmit = async (e) => {
          e.preventDefault();
          const sel = document.getElementById('ta-uid');
          const invUid = sel.value;
          const invName = String(sel.options[sel.selectedIndex].dataset.name || '').slice(0, 120);
          const submitBtn = document.getElementById('ta-submit');
          submitBtn.disabled = true; submitBtn.textContent = 'Assigning…';
          try {
            const ref = await db.collection('agreements').add({
              investor_uid: invUid, investor_name: invName,
              title: String(tpl.title || '').slice(0, 200), category: tpl.category || 'General',
              file_url: tpl.file_url || '', file_name: String(tpl.file_name || '').slice(0, 255),
              document_text: String(tpl.document_text || '').slice(0, 50000),
              fast_sign_status: 'pending', uploaded_by: E.ctx.user.uid,
              created_at: firebase.firestore.FieldValue.serverTimestamp(),
              updated_at: firebase.firestore.FieldValue.serverTimestamp()
            });
            await E.logAudit('AGREEMENT_ASSIGNED_FROM_TEMPLATE', 'agreements', invUid, { template_id: tpl.id, agreement_id: ref.id });
            E.closeModal();
            E.showToast(`Agreement assigned to ${invName}.`, 'success');
            await renderOwnerAgreements(body);
          } catch (err) {
            E.showToast(E.formatDbError(err, 'assign-template'), 'error');
            submitBtn.disabled = false; submitBtn.textContent = 'Assign Copy';
          }
        };
      };
    });
    body.querySelectorAll('[data-send-agr]').forEach(btn => {
      const agr = list.find(x => x.id === btn.dataset.sendAgr);
      btn.onclick = async () => {
        try {
          const resp = await E.callIntraFastSign(signCfg.createRequestPath || '/envelopes', 'POST', {
            agreement_id: agr.id, title: agr.title, file_url: agr.file_url, signer_uid: agr.investor_uid
          });
          await db.collection('agreements').doc(agr.id).update({
            fast_sign_status: 'sent', envelope_id: resp.envelope_id || resp.id || '',
            sent_at: firebase.firestore.FieldValue.serverTimestamp(), updated_at: firebase.firestore.FieldValue.serverTimestamp()
          });
          await E.logAudit('AGREEMENT_SENT_FAST_SIGN', 'agreements', agr.investor_uid, { agreement_id: agr.id });
          E.showToast('Sent to CodeBihin Intra Fast Sign.', 'success');
          await renderOwnerAgreements(body);
        } catch (err) { E.showToast(E.formatDbError(err, 'send-fast-sign'), 'error'); }
      };
    });

    document.getElementById('upload-agr-btn').onclick = () => {
      const recipientOptions = [
        `<option value="TEMPLATE" data-name="Template / Unassigned">General Template / Unassigned (Save for Later)</option>`,
        ...investors.map(u => `<option value="${E.escapeHtml(u.uid)}" data-name="${E.escapeHtml(u.full_name || u.email)}">${E.escapeHtml(u.full_name || u.email)} (${E.escapeHtml(u.role)})</option>`)
      ].join('');
      E.openModal('Upload Investment Agreement', `
        <form id="agr-up-form" class="flex flex-col gap-2">
          <div class="form-group">
            <label>Assign To</label>
            <select id="au-uid" class="form-control">${recipientOptions}</select>
            ${!investors.length ? '<div class="text-xs text-muted mt-1">No investors or applicants yet — saving as a reusable Template. You can assign copies to investors later.</div>' : ''}
          </div>
          <div class="form-grid">
            <div class="form-group"><label>Title *</label><input id="au-title" class="form-control" required maxlength="200" placeholder="e.g., Shareholder Equity Agreement v1" /></div>
            <div class="form-group"><label>Category</label><select id="au-cat" class="form-control"><option>Equity</option><option>Loan</option><option>Donation</option><option>NDA</option><option>Governance</option><option>General</option></select></div>
          </div>
          <div class="form-group"><label>Upload PDF / Document (max 10MB)</label><input id="au-file" type="file" class="form-control" accept=".pdf,.png,.jpg,.jpeg,.webp" /></div>
          <div class="form-group"><label>Or Hosted PDF URL (https://)</label><input id="au-url" type="url" class="form-control" placeholder="https://..." /></div>
          <div class="form-group"><label>Readable Key Clauses / Agreement Text (shown inside portal)</label><textarea id="au-text" class="form-control" rows="4" maxlength="50000" placeholder="Paste key clauses or full text for easy in-portal reading…"></textarea></div>
          <div class="flex justify-end gap-2 mt-2"><button type="submit" class="btn btn-primary" id="au-submit">Save Agreement</button></div>
        </form>
      `, 'wide');
      document.getElementById('agr-up-form').onsubmit = async (e) => {
        e.preventDefault();
        const btn = document.getElementById('au-submit');
        btn.disabled = true; btn.textContent = 'Uploading…';
        try {
          const sel = document.getElementById('au-uid');
          const invUid = sel.value;
          const isTemplate = invUid === 'TEMPLATE';
          const invName = String(sel.options[sel.selectedIndex].dataset.name || '').slice(0, 120);
          let fileUrl = document.getElementById('au-url').value.trim();
          if (fileUrl && !/^https:\/\//i.test(fileUrl)) {
            throw new Error('Hosted PDF URL must start with https:// (required by security rules).');
          }
          let fileName = '';
          const file = document.getElementById('au-file').files[0];
          if (file) {
            const storageFolder = isTemplate ? 'agreements/templates' : `agreements/${invUid}`;
            const up = await E.uploadFile(storageFolder, file);
            fileUrl = up.url; fileName = up.name;
          }
          const ref = await db.collection('agreements').add({
            investor_uid: invUid, investor_name: invName,
            title: document.getElementById('au-title').value.trim().slice(0, 200),
            category: document.getElementById('au-cat').value,
            file_url: fileUrl, file_name: String(fileName || '').slice(0, 255),
            document_text: document.getElementById('au-text').value.trim().slice(0, 50000),
            fast_sign_status: 'pending', uploaded_by: E.ctx.user.uid,
            created_at: firebase.firestore.FieldValue.serverTimestamp(),
            updated_at: firebase.firestore.FieldValue.serverTimestamp()
          });
          await E.logAudit(isTemplate ? 'AGREEMENT_TEMPLATE_UPLOADED' : 'AGREEMENT_UPLOADED', 'agreements', isTemplate ? null : invUid, { agreement_id: ref.id });
          E.closeModal();
          E.showToast(isTemplate ? 'Agreement template saved.' : 'Agreement assigned to investor.', 'success');
          await renderOwnerAgreements(body);
        } catch (err) {
          E.showToast(E.formatDbError(err, 'upload-agreement'), 'error');
          btn.disabled = false; btn.textContent = 'Save Agreement';
        }
      };
    };
  }

  // 6. WITHDRAWALS (APPROVE / REJECT / INFO / MANUAL REPAYMENT)
  async function renderOwnerWithdrawals(body) {
    const db = E.ctx.db;
    const snap = await db.collection('withdrawals').get();
    const list = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => E.toTimestampMs(b.created_at) - E.toTimestampMs(a.created_at));

    body.innerHTML = `
      <div class="alert alert-blue mb-2 text-sm">Funds are <strong>never</strong> transferred automatically. Verify external payment manually before recording a repayment entry.</div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Date</th><th>Investor</th><th>Category</th><th>Amount</th><th>Status</th><th>Repayment Ref</th><th>Action</th></tr></thead>
          <tbody>
            ${list.map(w => `
              <tr>
                <td class="text-xs">${E.formatDate(w.created_at)}</td>
                <td><strong>${E.escapeHtml(w.investor_name || w.investor_uid)}</strong></td>
                <td>${E.escapeHtml(w.category)}</td>
                <td class="font-semibold">${E.formatINR(w.amount_inr)}</td>
                <td>${E.statusBadge(w.status)}</td>
                <td class="mono text-xs">${E.escapeHtml(w.repayment_ref || '—')}</td>
                <td><button class="btn btn-secondary btn-sm" data-manage-wd="${w.id}">${w.status === 'repaid' ? 'View' : 'Review'}</button></td>
              </tr>`).join('') || `<tr><td colspan="7">${E.renderEmptyState('No withdrawal requests', 'Investor requests will appear here for review.')}</td></tr>`}
          </tbody>
        </table>
      </div>
    `;

    body.querySelectorAll('[data-manage-wd]').forEach(btn => {
      const w = list.find(x => x.id === btn.dataset.manageWd);
      btn.onclick = () => {
        const isLocked = w.status === 'repaid';
        E.openModal(`Withdrawal Request: ${w.investor_name || w.investor_uid}`, `
          <div class="kv-grid mb-2">
            <div><div class="kv-label">Category</div><div class="kv-val">${E.escapeHtml(w.category)}</div></div>
            <div><div class="kv-label">Amount</div><div class="kv-val">${E.formatINR(w.amount_inr)}</div></div>
            <div><div class="kv-label">Bank / UPI</div><div class="text-sm">${E.escapeHtml(w.bank_or_upi_details || '—')}</div></div>
            <div><div class="kv-label">Reason</div><div class="text-sm">${E.escapeHtml(w.reason)}</div></div>
          </div>
          ${w.applicant_response ? `<div class="alert alert-blue mb-2 text-sm"><strong>Investor Response:</strong> ${E.escapeHtml(w.applicant_response)}</div>` : ''}
          ${isLocked ? `<div class="alert alert-green mb-2 text-sm"><strong>Already Repaid (Locked):</strong> Repayment ref <span class="mono">${E.escapeHtml(w.repayment_ref || '—')}</span> on ${E.escapeHtml(w.repayment_date || '—')}. Completed repayment records are immutable.</div>` : ''}
          <form id="wd-own-form" class="flex flex-col gap-2">
            <div class="form-group"><label>Decision / Status</label>
              <select id="wo-status" class="form-control" ${isLocked ? 'disabled' : ''}>
                ${['pending', 'info_required', 'approved', 'rejected', 'repaid'].map(s => `<option value="${s}" ${w.status === s ? 'selected' : ''}>${s}</option>`).join('')}
              </select>
            </div>
            <div class="form-group"><label>Owner Note / Info Request</label><textarea id="wo-notes" class="form-control" rows="2" maxlength="2000" ${isLocked ? 'disabled' : ''}>${E.escapeHtml(w.owner_notes || '')}</textarea></div>
            <hr class="divider" />
            <div class="text-xs font-semibold text-muted">Manual Repayment Verification (required when status = repaid)</div>
            <div class="form-grid">
              <div class="form-group"><label>Repayment UTR / Ref (min 3 chars)</label><input id="wo-ref" class="form-control" maxlength="128" value="${E.escapeHtml(w.repayment_ref || '')}" ${isLocked ? 'disabled' : ''} /></div>
              <div class="form-group"><label>Repayment Date</label><input id="wo-date" type="date" class="form-control" value="${E.escapeHtml(w.repayment_date || '')}" ${isLocked ? 'disabled' : ''} /></div>
              <div class="form-group"><label>Paid Amount (INR)</label><input id="wo-amt" type="number" step="0.01" min="0" class="form-control" value="${w.repayment_amount_inr || w.amount_inr}" ${isLocked ? 'disabled' : ''} /></div>
            </div>
            ${!isLocked ? `<div class="flex justify-end gap-2 mt-2"><button type="submit" class="btn btn-primary">Save Decision</button></div>` : `<div class="flex justify-end gap-2 mt-2"><button type="button" class="btn btn-secondary" onclick="EduGM.closeModal()">Close</button></div>`}
          </form>
        `, 'wide');
        if (!isLocked) {
          document.getElementById('wd-own-form').onsubmit = async (e) => {
            e.preventDefault();
            try {
              const st = document.getElementById('wo-status').value;
              const ref = document.getElementById('wo-ref').value.trim().slice(0, 128);
              const paidDate = document.getElementById('wo-date').value;
              const paidAmt = Number(document.getElementById('wo-amt').value || 0);
              if (st === 'repaid' && (ref.length < 3 || !paidDate || paidAmt <= 0)) {
                throw new Error('Repayment reference (min 3 chars), date, and positive amount are required to mark as repaid.');
              }
              const nowTs = firebase.firestore.FieldValue.serverTimestamp();
              const batch = db.batch();
              batch.update(db.collection('withdrawals').doc(w.id), {
                status: st, owner_notes: document.getElementById('wo-notes').value.trim().slice(0, 2000),
                repayment_ref: ref, repayment_date: paidDate, repayment_amount_inr: paidAmt,
                processed_by: E.ctx.user.uid, processed_at: nowTs,
                updated_at: nowTs
              });
              if (st === 'repaid') {
                batch.set(db.collection('investments').doc(), {
                  investor_uid: w.investor_uid, investor_name: String(w.investor_name || '').slice(0, 120),
                  category: w.category, entry_type: 'repayment', amount_inr: -Math.abs(paidAmt),
                  equity_pct: 0, payment_ref: ref, payment_date: paidDate,
                  reason: `Manual repayment for withdrawal ${w.id}`.slice(0, 1000), status: 'Repaid',
                  verified_by: E.ctx.user.uid, created_at: nowTs, updated_at: nowTs
                });
              }
              await batch.commit();
              await E.logAudit(`WITHDRAWAL_${st.toUpperCase()}`, 'withdrawals', w.investor_uid, { withdrawal_id: w.id, ref });
              E.closeModal();
              E.showToast('Withdrawal record updated.', 'success');
              await renderOwnerWithdrawals(body);
            } catch (err) {
              E.showToast(E.formatDbError(err, 'update-withdrawal'), 'error');
            }
          };
        }
      };
    });
  }

  // 7. NOTICES & PRIVATE MESSAGES
  async function renderOwnerNotices(body) {
    const db = E.ctx.db;
    const [noticeSnap, usersSnap] = await Promise.all([
      db.collection('notices').get(),
      db.collection('users').get()
    ]);
    const notices = noticeSnap.docs.map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => E.toTimestampMs(b.created_at) - E.toTimestampMs(a.created_at));
    const investors = usersSnap.docs.map(d => ({ uid: d.id, ...d.data() })).filter(u => ['investor', 'board_member'].includes(u.role));

    body.innerHTML = `
      <div class="card mb-2 flex items-center justify-between flex-wrap gap-2">
        <div><h3>Owner Notices</h3><p class="text-sm text-muted">Broadcast announcements to everyone or selected shareholders.</p></div>
        <button id="send-notice-btn" class="btn btn-primary">+ Send Notice</button>
      </div>
      ${notices.map(n => `
        <div class="card mb-2">
          <div class="flex items-center justify-between flex-wrap gap-2">
            <div class="flex items-center gap-1">
              <h4>${E.escapeHtml(n.title)}</h4>
              <span class="badge ${n.priority === 'urgent' ? 'badge-red' : n.priority === 'important' ? 'badge-amber' : 'badge-blue'}">${E.escapeHtml(n.priority || 'normal')}</span>
              <span class="badge badge-gray">${(n.target_uids || []).length === 0 ? 'All Shareholders' : `${n.target_uids.length} Selected`}</span>
            </div>
            <span class="text-xs text-muted">${E.formatDateTime(n.created_at)}</span>
          </div>
          <p class="text-sm mt-1" style="white-space:pre-wrap;">${E.escapeHtml(n.body)}</p>
        </div>`).join('') || `<div class="card">${E.renderEmptyState('No notices sent', 'Publish an official notice above.')}</div>`}
    `;

    document.getElementById('send-notice-btn').onclick = () => {
      E.openModal('Send Official Notice', `
        <form id="notice-form" class="flex flex-col gap-2">
          <div class="form-group"><label>Title *</label><input id="nf-title" class="form-control" required maxlength="200" /></div>
          <div class="form-grid">
            <div class="form-group"><label>Priority</label><select id="nf-prio" class="form-control"><option value="normal">Normal</option><option value="important">Important</option><option value="urgent">Urgent</option></select></div>
            <div class="form-group"><label>Audience</label><select id="nf-scope" class="form-control"><option value="all">All Active Shareholders</option><option value="selected">Selected Investors Only</option></select></div>
          </div>
          <div id="nf-sel-wrap" class="hidden">
            <div class="kv-label mb-1">Select Recipients</div>
            <div class="check-list">
              ${investors.map(u => `<label class="check-row"><span><input type="checkbox" value="${u.uid}" style="margin-right:0.5rem;" />${E.escapeHtml(u.full_name || u.email)}</span><span class="text-xs text-muted">${E.escapeHtml(u.role)}</span></label>`).join('') || '<p class="text-xs text-muted">No active investors.</p>'}
            </div>
          </div>
          <div class="form-group"><label>Notice Body *</label><textarea id="nf-body" class="form-control" rows="5" required maxlength="10000"></textarea></div>
          <div class="flex justify-end gap-2 mt-2"><button type="submit" class="btn btn-primary">Publish Notice</button></div>
        </form>
      `);
      document.getElementById('nf-scope').onchange = (e) => {
        document.getElementById('nf-sel-wrap').classList.toggle('hidden', e.target.value !== 'selected');
      };
      document.getElementById('notice-form').onsubmit = async (e) => {
        e.preventDefault();
        try {
          const scope = document.getElementById('nf-scope').value;
          const targets = scope === 'selected' ? [...document.querySelectorAll('#nf-sel-wrap input:checked')].map(i => i.value) : [];
          if (scope === 'selected' && !targets.length) throw new Error('Pick at least one recipient.');
          await db.collection('notices').add({
            title: document.getElementById('nf-title').value.trim().slice(0, 200),
            body: document.getElementById('nf-body').value.trim().slice(0, 10000),
            priority: document.getElementById('nf-prio').value,
            target_scope: scope, target_uids: targets,
            created_by: E.ctx.user.uid, created_at: firebase.firestore.FieldValue.serverTimestamp()
          });
          await E.logAudit('NOTICE_SENT', 'notices', null, { scope, count: targets.length });
          E.closeModal();
          E.showToast('Notice published.', 'success');
          await renderOwnerNotices(body);
        } catch (err) {
          E.showToast(E.formatDbError(err, 'send-notice'), 'error');
        }
      };
    };
  }

  let selectedMsgUid = null;
  async function renderOwnerMessages(body) {
    const db = E.ctx.db;
    const [usersSnap, msgSnap] = await Promise.all([
      db.collection('users').get(),
      db.collection('messages').get()
    ]);
    const investors = usersSnap.docs.map(d => ({ uid: d.id, ...d.data() })).filter(u => ['investor', 'board_member', 'suspended'].includes(u.role));
    const allMsgs = msgSnap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => E.toTimestampMs(a.created_at) - E.toTimestampMs(b.created_at));
    if (!selectedMsgUid && investors.length) selectedMsgUid = investors[0].uid;
    const thread = allMsgs.filter(m => m.investor_uid === selectedMsgUid);
    const activeUser = investors.find(u => u.uid === selectedMsgUid);

    body.innerHTML = `
      <div class="messages-layout">
        <div class="messages-list">
          ${investors.map(u => {
            const unread = allMsgs.filter(m => m.investor_uid === u.uid && !m.read_by_owner && m.sender_uid !== E.ctx.user.uid).length;
            return `<button class="msg-contact ${u.uid === selectedMsgUid ? 'active' : ''}" data-msg-uid="${u.uid}">
              <div><div class="font-semibold text-sm">${E.escapeHtml(u.full_name || u.email)}</div><div class="text-xs text-muted">${E.escapeHtml(u.role)}</div></div>
              ${unread ? `<span class="nav-count">${unread}</span>` : ''}
            </button>`;
          }).join('') || `<div class="p-3 text-xs text-muted" style="padding:1rem;">No shareholders yet.</div>`}
        </div>
        <div class="messages-thread">
          ${activeUser ? `
            <div style="padding:0.75rem 1rem; border-bottom:1px solid var(--border-subtle); font-weight:600;">${E.escapeHtml(activeUser.full_name || activeUser.email)}</div>
            <div class="messages-feed" id="own-msg-feed">
              ${thread.map(m => `<div class="bubble ${m.sender_uid === E.ctx.user.uid ? 'me' : 'them'}"><div>${E.escapeHtml(m.body)}</div><div class="bubble-meta">${E.escapeHtml(m.sender_name || m.sender_role)} • ${E.formatDateTime(m.created_at)}</div></div>`).join('') || E.renderEmptyState('No messages yet', 'Send a private message below.')}
            </div>
            <form id="own-msg-form" class="messages-composer">
              <input id="own-msg-input" class="form-control" required maxlength="5000" placeholder="Write a private reply…" />
              <button type="submit" class="btn btn-primary">Send</button>
            </form>
          ` : `<div class="empty-state">Select a shareholder to view their private thread.</div>`}
        </div>
      </div>
    `;
    const feed = document.getElementById('own-msg-feed');
    if (feed) feed.scrollTop = feed.scrollHeight;
    body.querySelectorAll('[data-msg-uid]').forEach(b => {
      b.onclick = () => { selectedMsgUid = b.dataset.msgUid; renderOwnerMessages(body); };
    });
    const form = document.getElementById('own-msg-form');
    if (form) {
      form.onsubmit = async (e) => {
        e.preventDefault();
        const text = document.getElementById('own-msg-input').value.trim().slice(0, 5000);
        if (!text) return;
        try {
          await db.collection('messages').add({
            investor_uid: selectedMsgUid, sender_uid: E.ctx.user.uid,
            sender_name: String(E.ctx.profile.full_name || 'EduGM Owner').slice(0, 120), sender_role: 'owner',
            body: text, read_by_owner: true, read_by_investor: false,
            created_at: firebase.firestore.FieldValue.serverTimestamp()
          });
          await E.logAudit('PRIVATE_MESSAGE_SENT', 'messages', selectedMsgUid, {});
          await renderOwnerMessages(body);
        } catch (err) {
          E.showToast(E.formatDbError(err, 'owner-send-message'), 'error');
        }
      };
    }
  }

  // 8. ADMIN SECURITY, PERMISSIONS & GLOBAL SETTINGS
  async function renderOwnerSecurity(body) {
    const db = E.ctx.db;
    const settings = await E.loadPortalSettings();
    const usersSnap = await db.collection('users').get();
    const users = usersSnap.docs.map(d => ({ uid: d.id, ...d.data() })).filter(u => u.role !== 'owner');

    body.innerHTML = `
      <div class="two-col-grid mb-2">
        <div class="card">
          <h3>Global Safety Controls</h3>
          <div class="toggle-row">
            <div><div class="font-semibold text-sm">Freeze New Investments</div><div class="text-xs text-muted">Temporarily pauses new investment actions globally.</div></div>
            <label class="switch danger"><input id="tg-inv" type="checkbox" ${settings.investments_frozen ? 'checked' : ''} /><span class="slider"></span></label>
          </div>
          <div class="toggle-row">
            <div><div class="font-semibold text-sm">Freeze Withdrawals</div><div class="text-xs text-muted">Blocks new withdrawal requests while keeping records intact.</div></div>
            <label class="switch danger"><input id="tg-wd" type="checkbox" ${settings.withdrawals_frozen ? 'checked' : ''} /><span class="slider"></span></label>
          </div>
        </div>
        <div class="card">
          <h3>Governance Parameters</h3>
          <form id="gov-settings-form" class="form-grid mt-1">
            <div class="form-group"><label>Equity Funding Target (INR)</label><input id="gs-target" type="number" min="0" class="form-control" value="${Number(settings.equity_funding_target_inr ?? 1000000)}" required /></div>
            <div class="form-group"><label>Proposal Support Min % (≥30%)</label><input id="gs-sup" type="number" min="30" max="100" class="form-control" value="${Math.max(30, Number(settings.proposal_support_min_pct ?? 30))}" required /></div>
            <div class="form-group"><label>Removal Support Min % (≥30%)</label><input id="gs-rem-sup" type="number" min="30" max="100" class="form-control" value="${Math.max(30, Number(settings.removal_support_min_pct ?? 30))}" required /></div>
            <div class="form-group"><label>Owner Candidate Min % (≥25%)</label><input id="gs-cand" type="number" min="25" max="100" class="form-control" value="${Math.max(25, Number(settings.owner_candidate_min_share_pct ?? 25))}" required /></div>
            <div class="form-group"><label>Majority Threshold % (≥50%)</label><input id="gs-maj" type="number" min="50" max="100" class="form-control" value="${Math.max(50, Number(settings.majority_threshold_pct ?? 50))}" required /></div>
            <div style="grid-column:1 / -1;"><button type="submit" class="btn btn-primary btn-sm">Save Governance Settings</button></div>
          </form>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h3>Investor Accounts, Permissions &amp; Protected Removal</h3></div>
        <div class="alert alert-blue mb-2 text-xs">
          <strong>Protection Rule:</strong> Suspended or frozen accounts retain all signed agreements, ownership, and financial records. Invested shareholders <strong>cannot</strong> be removed without a formal <strong>Investor Removal Vote</strong> supported by allegation and proof.
        </div>
        <div class="table-wrap" style="border:none; box-shadow:none;">
          <table>
            <thead><tr><th>Account</th><th>Role / Equity</th><th>Status</th><th>Permissions</th><th>Actions</th></tr></thead>
            <tbody>
              ${users.map(u => `
                <tr>
                  <td><strong>${E.escapeHtml(u.full_name || u.email)}</strong><div class="text-xs text-muted">${E.escapeHtml(u.email)}</div></td>
                  <td>${E.statusBadge(u.role)} <span class="text-xs font-semibold">${E.formatPct(u.share_percentage || 0)}</span></td>
                  <td>${E.statusBadge(u.account_status || 'active')}</td>
                  <td class="text-xs">
                    Vote: ${u.can_vote !== false ? '✓' : '✕'} • Prop: ${u.can_create_proposals !== false ? '✓' : '✕'}<br>
                    Inv: ${!u.frozen_investments ? '✓' : 'Frozen'} • Wd: ${!u.frozen_withdrawals ? '✓' : 'Frozen'}
                  </td>
                  <td>
                    <div class="flex flex-wrap gap-1">
                      <button class="btn btn-secondary btn-sm" data-sec-edit="${u.uid}">Manage</button>
                      <button class="btn btn-soft btn-sm" data-sec-act="${u.uid}">Activity</button>
                      ${['investor', 'board_member'].includes(u.role) && Number(u.share_percentage || 0) > 0 ? `<button class="btn btn-danger btn-sm" onclick="EduGM.navigate('voting', 'investor_removal')">Removal Vote</button>` : ''}
                    </div>
                  </td>
                </tr>`).join('') || `<tr><td colspan="5">${E.renderEmptyState('No non-owner accounts', 'Activated investors and applicants appear here.')}</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;

    const toggleSetting = async (field, val, el) => {
      try {
        await db.collection('portal_settings').doc('governance').set({ [field]: val, updated_at: firebase.firestore.FieldValue.serverTimestamp() }, { merge: true });
        await E.loadPortalSettings();
        await E.logAudit(`SETTING_${field.toUpperCase()}`, 'security', null, { value: val });
        E.showToast('Setting updated.', 'success');
      } catch (err) {
        if (el) el.checked = !val;
        E.showToast(E.formatDbError(err, `toggle-${field}`), 'error');
      }
    };
    document.getElementById('tg-inv').onchange = (e) => toggleSetting('investments_frozen', e.target.checked, e.target);
    document.getElementById('tg-wd').onchange = (e) => toggleSetting('withdrawals_frozen', e.target.checked, e.target);

    document.getElementById('gov-settings-form').onsubmit = async (e) => {
      e.preventDefault();
      try {
        const targetInr = Number(document.getElementById('gs-target').value);
        const propSup = Number(document.getElementById('gs-sup').value);
        const remSup = Number(document.getElementById('gs-rem-sup').value);
        const candMin = Number(document.getElementById('gs-cand').value);
        const maj = Number(document.getElementById('gs-maj').value);
        if (targetInr < 0) throw new Error('Equity funding target cannot be negative.');
        if (propSup < 30 || propSup > 100) throw new Error('Proposal support minimum must be between 30% and 100%.');
        if (remSup < 30 || remSup > 100) throw new Error('Removal support minimum must be between 30% and 100%.');
        if (candMin < 25 || candMin > 100) throw new Error('Owner candidate minimum must be between 25% and 100%.');
        if (maj < 50 || maj > 100) throw new Error('Majority threshold must be between 50% and 100%.');
        const patch = {
          equity_funding_target_inr: targetInr,
          proposal_support_min_pct: propSup,
          removal_support_min_pct: remSup,
          owner_candidate_min_share_pct: candMin,
          majority_threshold_pct: maj,
          updated_at: firebase.firestore.FieldValue.serverTimestamp()
        };
        await db.collection('portal_settings').doc('governance').set(patch, { merge: true });
        await E.loadPortalSettings();
        await E.logAudit('GOVERNANCE_SETTINGS_UPDATED', 'security', null, patch);
        E.showToast('Governance parameters saved.', 'success');
      } catch (err) {
        E.showToast(E.formatDbError(err, 'save-governance-settings'), 'error');
      }
    };

    body.querySelectorAll('[data-sec-edit]').forEach(btn => {
      const u = users.find(x => x.uid === btn.dataset.secEdit);
      btn.onclick = () => openManageAccountModal(u, body);
    });
    body.querySelectorAll('[data-sec-act]').forEach(btn => {
      const u = users.find(x => x.uid === btn.dataset.secAct);
      btn.onclick = () => openInvestorActivityModal(u);
    });
  }

  function openManageAccountModal(u, body) {
    E.openModal(`Security Controls: ${u.full_name || u.email}`, `
      <form id="sec-acc-form" class="flex flex-col gap-2">
        <div class="form-group"><label>Account Login Status</label>
          <select id="sa-status" class="form-control">
            <option value="active" ${u.account_status === 'active' ? 'selected' : ''}>active</option>
            <option value="suspended" ${u.account_status === 'suspended' ? 'selected' : ''}>suspended (Login Disabled, Records Retained)</option>
          </select>
        </div>
        <label class="flex items-center gap-2 text-sm"><input id="sa-fi" type="checkbox" ${u.frozen_investments ? 'checked' : ''} /> Freeze New Investments</label>
        <label class="flex items-center gap-2 text-sm"><input id="sa-fw" type="checkbox" ${u.frozen_withdrawals ? 'checked' : ''} /> Freeze Withdrawals</label>
        <label class="flex items-center gap-2 text-sm"><input id="sa-vote" type="checkbox" ${u.can_vote !== false ? 'checked' : ''} /> Allow Voting</label>
        <label class="flex items-center gap-2 text-sm"><input id="sa-prop" type="checkbox" ${u.can_create_proposals !== false ? 'checked' : ''} /> Allow Creating Proposals</label>
        <div class="flex justify-end gap-2 mt-2"><button type="submit" class="btn btn-primary">Save Controls</button></div>
      </form>
    `, 'narrow');
    document.getElementById('sec-acc-form').onsubmit = async (e) => {
      e.preventDefault();
      try {
        const patch = {
          account_status: document.getElementById('sa-status').value,
          frozen_investments: document.getElementById('sa-fi').checked,
          frozen_withdrawals: document.getElementById('sa-fw').checked,
          can_vote: document.getElementById('sa-vote').checked,
          can_create_proposals: document.getElementById('sa-prop').checked,
          updated_at: firebase.firestore.FieldValue.serverTimestamp()
        };
        await E.ctx.db.collection('users').doc(u.uid).update(patch);
        await E.ctx.db.collection('shareholders_public').doc(u.uid).update({ account_status: patch.account_status, updated_at: firebase.firestore.FieldValue.serverTimestamp() }).catch(() => {});
        await E.logAudit('ACCOUNT_CONTROLS_UPDATED', 'security', u.uid, patch);
        E.closeModal();
        E.showToast('Account security controls updated.', 'success');
        await renderOwnerSecurity(body);
      } catch (err) {
        E.showToast(E.formatDbError(err, 'manage-account-controls'), 'error');
      }
    };
  }

  async function openInvestorActivityModal(u) {
    const db = E.ctx.db;
    const [invSnap, agrSnap, wdSnap, logSnap] = await Promise.all([
      db.collection('investments').where('investor_uid', '==', u.uid).get(),
      db.collection('agreements').where('investor_uid', '==', u.uid).get(),
      db.collection('withdrawals').where('investor_uid', '==', u.uid).get(),
      db.collection('audit_logs').where('target_uid', '==', u.uid).get()
    ]);
    E.openModal(`Complete Activity: ${u.full_name || u.email}`, `
      <div class="kv-grid mb-2">
        <div><div class="kv-label">Role</div><div class="kv-val">${E.escapeHtml(u.role)}</div></div>
        <div><div class="kv-label">Equity Share</div><div class="kv-val">${E.formatPct(u.share_percentage || 0)}</div></div>
        <div><div class="kv-label">Verified Total</div><div class="kv-val">${E.formatINR(u.verified_investment_inr || 0)}</div></div>
        <div><div class="kv-label">Mobile</div><div class="kv-val">${E.escapeHtml(u.mobile || '—')}</div></div>
      </div>
      <div class="stats-grid" style="grid-template-columns:repeat(3,1fr);">
        <div class="card"><div class="stat-label">Investments</div><div class="stat-value">${invSnap.size}</div></div>
        <div class="card"><div class="stat-label">Agreements</div><div class="stat-value">${agrSnap.size}</div></div>
        <div class="card"><div class="stat-label">Withdrawals</div><div class="stat-value">${wdSnap.size}</div></div>
      </div>
      <h4 class="mb-1">Audit History (${logSnap.size})</h4>
      <div class="table-wrap"><table><thead><tr><th>Action</th><th>Date</th></tr></thead><tbody>
        ${logSnap.docs.map(d => d.data()).sort((a, b) => E.toTimestampMs(b.created_at) - E.toTimestampMs(a.created_at)).slice(0, 15).map(l => `<tr><td class="text-xs font-semibold">${E.escapeHtml(l.action)}</td><td class="text-xs text-muted">${E.formatDateTime(l.created_at)}</td></tr>`).join('') || '<tr><td colspan="2" class="text-xs text-muted">No events.</td></tr>'}
      </tbody></table></div>
    `, 'wide');
  }

  // 9. APPEND-ONLY AUDIT TRAIL
  async function renderAuditTrail(body) {
    const snap = await E.ctx.db.collection('audit_logs').limit(200).get();
    const logs = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => E.toTimestampMs(b.created_at) - E.toTimestampMs(a.created_at));
    body.innerHTML = `
      <div class="toolbar">
        <div class="toolbar-group">
          <input id="au-search" class="form-control search-input" placeholder="Search action, actor, target…" />
          <select id="au-cat" class="form-control" style="width:auto;">
            <option value="">All Categories</option>
            ${[...new Set(logs.map(l => l.category || 'general'))].map(c => `<option value="${E.escapeHtml(c)}">${E.escapeHtml(c)}</option>`).join('')}
          </select>
        </div>
        <button id="au-csv" class="btn btn-secondary btn-sm">Export CSV</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Timestamp</th><th>Action</th><th>Category</th><th>Actor</th><th>Details</th></tr></thead>
          <tbody id="au-tbody"></tbody>
        </table>
      </div>
    `;
    const draw = () => {
      const q = (document.getElementById('au-search').value || '').toLowerCase();
      const cat = document.getElementById('au-cat').value;
      const filtered = logs.filter(l => {
        if (cat && (l.category || 'general') !== cat) return false;
        return `${l.action} ${l.actor_email} ${l.actor_uid} ${l.target_uid} ${JSON.stringify(l.details || {})}`.toLowerCase().includes(q);
      });
      document.getElementById('au-tbody').innerHTML = filtered.map(l => `
        <tr>
          <td class="text-xs text-muted">${E.formatDateTime(l.created_at)}</td>
          <td><strong>${E.escapeHtml(l.action)}</strong></td>
          <td><span class="badge badge-gray">${E.escapeHtml(l.category || 'general')}</span></td>
          <td class="text-xs">${E.escapeHtml(l.actor_email || l.actor_uid)}<div class="text-muted">${E.escapeHtml(l.actor_role || '')}</div></td>
          <td class="mono text-xs">${E.escapeHtml(typeof l.details === 'string' ? l.details : JSON.stringify(l.details || {}))}</td>
        </tr>`).join('') || `<tr><td colspan="5">${E.renderEmptyState('No matching audit logs', 'Audit entries are append-only and cannot be edited or deleted.')}</td></tr>`;
    };
    draw();
    document.getElementById('au-search').oninput = draw;
    document.getElementById('au-cat').onchange = draw;
    document.getElementById('au-csv').onclick = () => {
      E.downloadCsv('edugm_audit_trail.csv', ['Timestamp', 'Action', 'Category', 'Actor', 'Role', 'Target UID', 'Details'],
        logs.map(l => [E.formatDateTime(l.created_at), l.action, l.category || 'general', l.actor_email || l.actor_uid, l.actor_role || '', l.target_uid || '', JSON.stringify(l.details || {})]));
    };
  }

  E.ownerViews = {
    renderOwnerOverview,
    renderOwnerApplications,
    renderShareholding,
    renderOwnerInvestments,
    renderOwnerAgreements,
    renderOwnerWithdrawals,
    renderOwnerNotices,
    renderOwnerMessages,
    renderOwnerSecurity,
    renderAuditTrail
  };
})(window);
