/* EduGM Portal – Investor, Board Member & Applicant Views */
(function (root) {
  'use strict';

  const E = root.EduGM;

  async function renderInvestorOverview(body) {
    const db = E.ctx.db;
    const uid = E.ctx.user.uid;
    const p = E.ctx.profile;
    const settings = E.ctx.settings || {};

    const [invSnap, agrSnap, noticeAllSnap, noticeSelSnap, wdSnap, propSnap] = await Promise.all([
      db.collection('investments').where('investor_uid', '==', uid).get(),
      db.collection('agreements').where('investor_uid', '==', uid).get(),
      db.collection('notices').where('target_scope', '==', 'all').get(),
      db.collection('notices').where('target_uids', 'array-contains', uid).get(),
      db.collection('withdrawals').where('investor_uid', '==', uid).get(),
      db.collection('proposals').where('status', '==', 'open').get().catch(() => ({ size: 0 }))
    ]);

    const invs = invSnap.docs.map(d => d.data());
    const byCat = { Equity: 0, Loan: 0, Donation: 0 };
    invs.forEach(i => {
      if (byCat[i.category] != null) {
        byCat[i.category] += i.entry_type === 'repayment' ? -Math.abs(Number(i.amount_inr || 0)) : Number(i.amount_inr || 0);
      }
    });
    const pendingAgreements = agrSnap.docs.filter(d => ['pending', 'sent'].includes(d.data().fast_sign_status || 'pending')).length;
    const noticeIds = new Set([...noticeAllSnap.docs.map(d => d.id), ...noticeSelSnap.docs.map(d => d.id)]);
    const myNotices = noticeIds.size;
    const openWds = wdSnap.docs.filter(d => ['pending', 'info_required'].includes(d.data().status)).length;

    const freezeAlerts = [
      settings.investments_frozen || p.frozen_investments ? E.renderAlert('New investments are currently frozen by the Owner.', 'amber') : '',
      settings.withdrawals_frozen || p.frozen_withdrawals ? E.renderAlert('Withdrawals are currently frozen by the Owner. Existing signed agreements and ownership records remain intact.', 'amber') : ''
    ].join('');

    body.innerHTML = `
      ${freezeAlerts}
      <div class="stats-grid">
        <div class="card"><div class="stat-label">Account Status</div><div class="mt-1">${E.statusBadge(p.account_status || 'active')}</div><div class="stat-sub">Role: ${E.escapeHtml((p.role || '').replace('_', ' ').toUpperCase())}</div></div>
        <div class="card"><div class="stat-label">Verified Investment</div><div class="stat-value">${E.formatINR(p.verified_investment_inr || (byCat.Equity + byCat.Loan + byCat.Donation))}</div><div class="stat-sub">Across ${invs.length} ledger entry(ies)</div></div>
        <div class="card"><div class="stat-label">Assigned Equity</div><div class="stat-value">${E.formatPct(p.share_percentage || 0)}</div><div class="stat-sub">Voting weight in governance</div></div>
        <div class="card"><div class="stat-label">Pending Agreements</div><div class="stat-value">${pendingAgreements}</div><div class="stat-sub">Require reading / Fast Sign</div></div>
      </div>

      <div class="two-col-grid">
        <div class="card">
          <h3>My Portfolio Breakdown</h3>
          <div class="kv-grid mt-2">
            <div><div class="kv-label">Equity</div><div class="kv-val">${E.formatINR(byCat.Equity)}</div></div>
            <div><div class="kv-label">Loan</div><div class="kv-val">${E.formatINR(byCat.Loan)}</div></div>
            <div><div class="kv-label">Donation</div><div class="kv-val">${E.formatINR(byCat.Donation)}</div></div>
          </div>
          <p class="text-xs text-muted mt-2">You can only view your own records. Other investors' personal details, investments, agreements, and messages are strictly isolated.</p>
        </div>
        <div class="card">
          <h3>Action Checklist</h3>
          <div class="flex flex-col gap-2 mt-2">
            <div class="flex items-center justify-between"><span class="text-sm">Agreements awaiting signature</span><button class="btn btn-soft btn-sm" onclick="EduGM.navigate('agreements')">${pendingAgreements} open →</button></div>
            <div class="flex items-center justify-between"><span class="text-sm">Active shareholder proposals</span><button class="btn btn-soft btn-sm" onclick="EduGM.navigate('voting')">${propSnap.size} open →</button></div>
            <div class="flex items-center justify-between"><span class="text-sm">Owner notices</span><button class="btn btn-secondary btn-sm" onclick="EduGM.navigate('notices')">${myNotices} total →</button></div>
            <div class="flex items-center justify-between"><span class="text-sm">Open withdrawal requests</span><button class="btn btn-secondary btn-sm" onclick="EduGM.navigate('withdrawals')">${openWds} open →</button></div>
          </div>
        </div>
      </div>
    `;
  }

  async function renderInvestorProfile(body) {
    const p = E.ctx.profile;
    const u = E.ctx.user;
    body.innerHTML = `
      <div class="two-col-grid">
        <div class="card">
          <h3>My Profile</h3>
          <p class="text-xs text-muted mb-2">You may update your contact details. Role, shareholding, and permissions are controlled exclusively by governance &amp; Owner verification.</p>
          <form id="inv-profile-form" class="flex flex-col gap-2">
            <div class="form-group"><label>Email (Login ID)</label><input class="form-control" value="${E.escapeHtml(u.email || '')}" disabled /></div>
            <div class="form-group"><label>Full Name</label><input id="ip-name" class="form-control" maxlength="120" value="${E.escapeHtml(p.full_name || p.display_name || '')}" required /></div>
            <div class="form-group"><label>Mobile Number</label><input id="ip-mobile" class="form-control" maxlength="30" value="${E.escapeHtml(p.mobile || '')}" /></div>
            <div class="form-group"><label>Occupation</label><input id="ip-occ" class="form-control" maxlength="120" value="${E.escapeHtml(p.occupation || '')}" /></div>
            <div class="form-group"><label>Organisation</label><input id="ip-org" class="form-control" maxlength="200" value="${E.escapeHtml(p.organisation || '')}" /></div>
            <div class="form-group"><label>Address</label><textarea id="ip-addr" class="form-control" rows="2" maxlength="500">${E.escapeHtml(p.address || '')}</textarea></div>
            <div class="flex justify-between items-center mt-2">
              <button type="button" id="ip-reset-pw" class="btn btn-secondary btn-sm">Send Password Reset Email</button>
              <button type="submit" class="btn btn-primary btn-sm">Save Profile</button>
            </div>
          </form>
        </div>
        <div class="card">
          <h3>Account Status &amp; Permissions</h3>
          <div class="kv-grid mt-2">
            <div><div class="kv-label">Account Status</div><div class="mt-1">${E.statusBadge(p.account_status || 'active')}</div></div>
            <div><div class="kv-label">Portal Role</div><div class="mt-1">${E.statusBadge(p.role || 'investor')}</div></div>
            <div><div class="kv-label">Verified Since</div><div class="kv-val">${E.formatDate(p.activated_at || p.created_at)}</div></div>
            <div><div class="kv-label">Equity Share</div><div class="kv-val">${E.formatPct(p.share_percentage || 0)}</div></div>
          </div>
          <div class="mt-3">
            <div class="kv-label mb-1">Active Permissions</div>
            <div class="flex flex-wrap gap-1">
              <span class="badge ${p.can_invest !== false && !p.frozen_investments ? 'badge-green' : 'badge-red'}">Investments: ${p.can_invest !== false && !p.frozen_investments ? 'Enabled' : 'Frozen'}</span>
              <span class="badge ${p.can_withdraw !== false && !p.frozen_withdrawals ? 'badge-green' : 'badge-red'}">Withdrawals: ${p.can_withdraw !== false && !p.frozen_withdrawals ? 'Enabled' : 'Frozen'}</span>
              <span class="badge ${p.can_vote !== false ? 'badge-green' : 'badge-red'}">Voting: ${p.can_vote !== false ? 'Enabled' : 'Restricted'}</span>
              <span class="badge ${p.can_create_proposals !== false ? 'badge-green' : 'badge-red'}">Proposals: ${p.can_create_proposals !== false ? 'Enabled' : 'Restricted'}</span>
            </div>
          </div>
          <div class="alert alert-blue mt-3 text-xs">
            Even if an account is temporarily frozen or suspended, your signed agreements, ownership records, and complete financial history are permanently retained.
          </div>
        </div>
      </div>
    `;

    document.getElementById('inv-profile-form').onsubmit = async (e) => {
      e.preventDefault();
      try {
        const patch = {
          full_name: document.getElementById('ip-name').value.trim().slice(0, 120),
          display_name: document.getElementById('ip-name').value.trim().slice(0, 120),
          mobile: document.getElementById('ip-mobile').value.trim().slice(0, 30),
          occupation: document.getElementById('ip-occ').value.trim().slice(0, 120),
          organisation: document.getElementById('ip-org').value.trim().slice(0, 200),
          address: document.getElementById('ip-addr').value.trim().slice(0, 500),
          updated_at: firebase.firestore.FieldValue.serverTimestamp()
        };
        await E.ctx.db.collection('users').doc(u.uid).update(patch);
        await E.ctx.db.collection('shareholders_public').doc(u.uid).update({ display_name: patch.display_name, updated_at: firebase.firestore.FieldValue.serverTimestamp() }).catch(() => {});
        Object.assign(E.ctx.profile, {
          full_name: patch.full_name,
          display_name: patch.display_name,
          mobile: patch.mobile,
          occupation: patch.occupation,
          organisation: patch.organisation,
          address: patch.address
        });
        await E.logAudit('PROFILE_UPDATED', 'account', u.uid, {});
        E.showToast('Profile saved.', 'success');
      } catch (err) {
        E.showToast(E.formatDbError(err, 'save-profile'), 'error');
      }
    };

    document.getElementById('ip-reset-pw').onclick = async () => {
      try {
        await E.ctx.auth.sendPasswordResetEmail(u.email);
        E.showToast('Password reset link sent to your email.', 'success');
      } catch (err) { E.showToast(err.message, 'error'); }
    };
  }

  async function renderInvestorInvestments(body) {
    const db = E.ctx.db;
    const uid = E.ctx.user.uid;
    const settings = E.ctx.settings || {};
    const target = Number(settings.equity_funding_target_inr || 1000000);
    const snap = await db.collection('investments').where('investor_uid', '==', uid).get();
    const list = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => E.toTimestampMs(b.created_at) - E.toTimestampMs(a.created_at));

    const totals = { Equity: 0, Loan: 0, Donation: 0 };
    list.forEach(i => {
      if (totals[i.category] != null) totals[i.category] += i.entry_type === 'repayment' ? -Math.abs(Number(i.amount_inr || 0)) : Number(i.amount_inr || 0);
    });

    body.innerHTML = `
      <div class="stats-grid">
        <div class="card"><div class="stat-label">Equity Invested</div><div class="stat-value">${E.formatINR(totals.Equity)}</div><div class="stat-sub">Assigned share: ${E.formatPct(E.ctx.profile.share_percentage || 0)}</div></div>
        <div class="card"><div class="stat-label">Loan Balance</div><div class="stat-value">${E.formatINR(totals.Loan)}</div><div class="stat-sub">Net of recorded repayments</div></div>
        <div class="card"><div class="stat-label">Donations</div><div class="stat-value">${E.formatINR(totals.Donation)}</div><div class="stat-sub">Non-equity contribution</div></div>
        <div class="card"><div class="stat-label">Equity Funding Target</div><div class="stat-value">${E.formatINR(target)}</div><div class="stat-sub">Configured company target</div></div>
      </div>
      <div class="card mb-2">
        <h3>My Investment &amp; Correction History</h3>
        <p class="text-xs text-muted mt-1">Financial records are permanent and append-only. Any adjustment appears as a separate correction or reversal entry with a mandatory reason.</p>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Date</th><th>Type</th><th>Category</th><th>Amount (INR)</th><th>Equity %</th><th>Payment Ref</th><th>Status</th><th>Note</th></tr></thead>
          <tbody>
            ${list.map(i => `
              <tr>
                <td class="text-xs">${E.formatDate(i.payment_date || i.created_at)}</td>
                <td><span class="badge badge-gray">${E.escapeHtml(i.entry_type || 'investment')}</span></td>
                <td>${E.escapeHtml(i.category)}</td>
                <td class="font-semibold">${E.formatINR(i.amount_inr)}</td>
                <td>${i.equity_pct ? E.formatPct(i.equity_pct) : '—'}</td>
                <td class="mono">${E.escapeHtml(i.payment_ref || '—')}</td>
                <td>${E.statusBadge(i.status)}</td>
                <td class="text-xs text-muted">${E.escapeHtml(i.reason || '—')}</td>
              </tr>`).join('') || `<tr><td colspan="8">${E.renderEmptyState('No investment records yet', 'Verified investments confirmed by the Owner will appear here.')}</td></tr>`}
          </tbody>
        </table>
      </div>
    `;
  }

  async function renderInvestorAgreements(body) {
    const db = E.ctx.db;
    const uid = E.ctx.user.uid;
    const signCfg = (E.ctx.config && E.ctx.config.intraFastSign) || {};
    const snap = await db.collection('agreements').where('investor_uid', '==', uid).get();
    const list = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => E.toTimestampMs(b.created_at) - E.toTimestampMs(a.created_at));

    body.innerHTML = `
      <div class="card mb-2 flex items-center justify-between flex-wrap gap-2">
        <div>
          <h3>My Agreements &amp; CodeBihin Intra Fast Sign</h3>
          <p class="text-sm text-muted">Read every agreement inside the portal before signing or declining. Signed evidence is permanently archived.</p>
        </div>
        ${signCfg.enabled ? `<span class="badge badge-green">Intra Fast Sign Connected</span>` : `<span class="badge badge-amber">Intra Fast Sign Endpoint Not Enabled</span>`}
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Agreement</th><th>Category</th><th>Status</th><th>Signed / Sent</th><th>Actions</th></tr></thead>
          <tbody>
            ${list.map(a => `
              <tr>
                <td><strong>${E.escapeHtml(a.title)}</strong><div class="text-xs text-muted">${E.escapeHtml(a.file_name || '')}</div></td>
                <td>${E.escapeHtml(a.category || 'General')}</td>
                <td>${E.statusBadge(a.fast_sign_status || 'pending')}</td>
                <td class="text-xs text-muted">${E.formatDateTime(a.signed_at || a.sent_at || a.created_at)}</td>
                <td>
                  <div class="flex flex-wrap gap-1">
                    <button class="btn btn-secondary btn-sm" data-read-agr="${a.id}">Read Document</button>
                    ${(a.fast_sign_status || 'pending') === 'sent' ? `<button class="btn btn-primary btn-sm" data-sign-agr="${a.id}">Sign (Fast Sign)</button>` : ''}
                    ${['pending', 'sent'].includes(a.fast_sign_status || 'pending') ? `<button class="btn btn-danger btn-sm" data-rej-agr="${a.id}">Decline</button>` : ''}
                  </div>
                </td>
              </tr>`).join('') || `<tr><td colspan="5">${E.renderEmptyState('No agreements assigned yet', 'Agreements uploaded by the Owner for your account will appear here.')}</td></tr>`}
          </tbody>
        </table>
      </div>
    `;

    body.querySelectorAll('[data-read-agr]').forEach(btn => {
      const agr = list.find(x => x.id === btn.dataset.readAgr);
      btn.onclick = () => E.openDocumentPreviewModal(agr);
    });
    body.querySelectorAll('[data-sign-agr]').forEach(btn => {
      const agr = list.find(x => x.id === btn.dataset.signAgr);
      btn.onclick = () => signAgreementWithFastSign(agr, body);
    });
    body.querySelectorAll('[data-rej-agr]').forEach(btn => {
      const agr = list.find(x => x.id === btn.dataset.rejAgr);
      btn.onclick = () => openRejectAgreementModal(agr, body);
    });
  }

  function signAgreementWithFastSign(agr, body) {
    const signCfg = (E.ctx.config && E.ctx.config.intraFastSign) || {};
    if (!signCfg.enabled) {
      E.openModal('CodeBihin Intra Fast Sign Required', `
        <div class="alert alert-amber mb-2">
          The official CodeBihin Intra Fast Sign API endpoint is not yet enabled in <span class="mono">www/funding/config.js</span>.
        </div>
        <p class="text-sm text-muted">To maintain legal integrity, this portal will <strong>never fabricate</strong> a signature or mark an agreement as signed without a valid signature verification response from CodeBihin Intra Fast Sign.</p>
        <div class="flex justify-end mt-3"><button class="btn btn-primary" onclick="EduGM.closeModal()">Understood</button></div>
      `, 'narrow');
      return;
    }
    E.confirmAction({
      title: `Sign "${agr.title}" via CodeBihin Intra Fast Sign`,
      message: 'By proceeding, your signature request will be submitted to CodeBihin Intra Fast Sign. The document is marked signed only after a valid verification response is returned.',
      confirmLabel: 'Proceed to Sign',
      onConfirm: async () => {
        const path = (signCfg.signPath || '/envelopes/{id}/sign').replace('{id}', agr.envelope_id || agr.id);
        const resp = await E.callIntraFastSign(path, 'POST', {
          agreement_id: agr.id,
          envelope_id: agr.envelope_id || agr.id,
          signer_uid: E.ctx.user.uid,
          signer_email: E.ctx.user.email,
          signer_name: E.ctx.profile.full_name || E.ctx.user.email
        });
        const evidence = resp.verification_id || resp.signature_hash || resp.certificate_id;
        if (!evidence || resp.status === 'failed' || resp.status === 'rejected') {
          throw new Error('Intra Fast Sign did not return valid signature verification evidence.');
        }
        await E.ctx.db.collection('agreements').doc(agr.id).update({
          fast_sign_status: 'signed',
          signed_file_url: E.safeUrl(resp.signed_file_url) || agr.file_url || '',
          verification_evidence: String(evidence),
          signed_at: firebase.firestore.FieldValue.serverTimestamp(),
          updated_at: firebase.firestore.FieldValue.serverTimestamp()
        });
        await E.logAudit('AGREEMENT_SIGNED_FAST_SIGN', 'agreements', E.ctx.user.uid, { agreement_id: agr.id, evidence });
        E.showToast('Agreement signed & verified via CodeBihin Intra Fast Sign.', 'success');
        await renderInvestorAgreements(body);
      }
    });
  }

  function openRejectAgreementModal(agr, body) {
    E.openModal(`Decline Agreement: ${agr.title}`, `
      <form id="rej-agr-form" class="flex flex-col gap-2">
        <div class="form-group"><label>Reason for Declining *</label><textarea id="ra-reason" class="form-control" rows="3" required minlength="5" placeholder="Explain which clause or term needs revision…"></textarea></div>
        <div class="flex justify-end gap-2 mt-2">
          <button type="button" class="btn btn-secondary" onclick="EduGM.closeModal()">Cancel</button>
          <button type="submit" class="btn btn-danger">Confirm Decline</button>
        </div>
      </form>
    `, 'narrow');
    document.getElementById('rej-agr-form').onsubmit = async (e) => {
      e.preventDefault();
      try {
        const reason = document.getElementById('ra-reason').value.trim().slice(0, 1000);
        if (reason.length < 5) throw new Error('Reason must be at least 5 characters.');
        await E.ctx.db.collection('agreements').doc(agr.id).update({
          fast_sign_status: 'rejected',
          rejection_reason: reason,
          updated_at: firebase.firestore.FieldValue.serverTimestamp()
        });
        await E.logAudit('AGREEMENT_DECLINED', 'agreements', E.ctx.user.uid, { agreement_id: agr.id, reason });
        E.closeModal();
        E.showToast('Agreement declined and Owner notified in audit log.', 'success');
        await renderInvestorAgreements(body);
      } catch (err) {
        E.showToast(E.formatDbError(err, 'decline-agreement'), 'error');
      }
    };
  }

  async function renderInvestorNotices(body) {
    const uid = E.ctx.user.uid;
    const [allSnap, selSnap] = await Promise.all([
      E.ctx.db.collection('notices').where('target_scope', '==', 'all').get(),
      E.ctx.db.collection('notices').where('target_uids', 'array-contains', uid).get()
    ]);
    const map = new Map();
    allSnap.docs.forEach(d => map.set(d.id, { id: d.id, ...d.data() }));
    selSnap.docs.forEach(d => map.set(d.id, { id: d.id, ...d.data() }));
    const visible = [...map.values()].sort((a, b) => E.toTimestampMs(b.created_at) - E.toTimestampMs(a.created_at));

    body.innerHTML = `
      <div class="toolbar">
        <input id="inv-notice-search" class="form-control search-input" placeholder="Search notices…" />
      </div>
      <div id="inv-notice-list"></div>
    `;
    const listEl = document.getElementById('inv-notice-list');
    const draw = () => {
      const q = (document.getElementById('inv-notice-search').value || '').toLowerCase();
      const filtered = visible.filter(n => `${n.title} ${n.body}`.toLowerCase().includes(q));
      listEl.innerHTML = filtered.map(n => `
        <div class="card mb-2" style="border-left:4px solid ${n.priority === 'urgent' ? '#DC2626' : n.priority === 'important' ? '#F59E0B' : 'var(--primary-blue)'};">
          <div class="flex items-center justify-between flex-wrap gap-2">
            <div class="flex items-center gap-1">
              <h4>${E.escapeHtml(n.title)}</h4>
              <span class="badge ${n.priority === 'urgent' ? 'badge-red' : n.priority === 'important' ? 'badge-amber' : 'badge-blue'}">${E.escapeHtml(n.priority || 'normal')}</span>
            </div>
            <span class="text-xs text-muted">${E.formatDateTime(n.created_at)}</span>
          </div>
          <p class="text-sm mt-1" style="white-space:pre-wrap;">${E.escapeHtml(n.body)}</p>
        </div>`).join('') || `<div class="card">${E.renderEmptyState('No notices yet', 'Official Owner notices will appear here.')}</div>`;
    };
    draw();
    document.getElementById('inv-notice-search').oninput = draw;
  }

  async function renderInvestorMessages(body) {
    const db = E.ctx.db;
    const uid = E.ctx.user.uid;
    const snap = await db.collection('messages').where('investor_uid', '==', uid).get();
    const msgs = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => E.toTimestampMs(a.created_at) - E.toTimestampMs(b.created_at));

    body.innerHTML = `
      <div class="card mb-2">
        <h3>Private Messages with EduGM Owner</h3>
        <p class="text-xs text-muted">Strictly private 1-to-1 communication thread. Other investors cannot read these messages.</p>
      </div>
      <div class="card" style="padding:0; overflow:hidden;">
        <div class="messages-thread" style="max-height:560px;">
          <div class="messages-feed" id="inv-msg-feed">
            ${msgs.map(m => `
              <div class="bubble ${m.sender_uid === uid ? 'me' : 'them'}">
                <div>${E.escapeHtml(m.body)}</div>
                <div class="bubble-meta">${E.escapeHtml(m.sender_name || m.sender_role)} • ${E.formatDateTime(m.created_at)}</div>
              </div>`).join('') || E.renderEmptyState('No messages yet', 'Start a private message thread with the Owner below.')}
          </div>
          <form id="inv-msg-form" class="messages-composer">
            <input id="inv-msg-input" class="form-control" required maxlength="5000" placeholder="Write a private message to the Owner…" />
            <button type="submit" class="btn btn-primary">Send</button>
          </form>
        </div>
      </div>
    `;
    const feed = document.getElementById('inv-msg-feed');
    if (feed) feed.scrollTop = feed.scrollHeight;

    document.getElementById('inv-msg-form').onsubmit = async (e) => {
      e.preventDefault();
      const text = document.getElementById('inv-msg-input').value.trim().slice(0, 5000);
      if (!text) return;
      try {
        await db.collection('messages').add({
          investor_uid: uid,
          sender_uid: uid,
          sender_name: String(E.ctx.profile.full_name || E.ctx.user.email || 'Shareholder').slice(0, 120),
          sender_role: E.ctx.profile.role || 'investor',
          body: text,
          read_by_owner: false,
          read_by_investor: true,
          created_at: firebase.firestore.FieldValue.serverTimestamp()
        });
        await E.logAudit('PRIVATE_MESSAGE_SENT', 'messages', uid, {});
        await renderInvestorMessages(body);
      } catch (err) {
        E.showToast(E.formatDbError(err, 'send-message'), 'error');
      }
    };
  }

  async function renderInvestorWithdrawals(body) {
    const db = E.ctx.db;
    const uid = E.ctx.user.uid;
    const p = E.ctx.profile;
    const settings = E.ctx.settings || {};
    const rules = (E.ctx.config && E.ctx.config.withdrawalRules) || {};
    const frozen = Boolean(settings.withdrawals_frozen || p.frozen_withdrawals || p.can_withdraw === false);

    const snap = await db.collection('withdrawals').where('investor_uid', '==', uid).get();
    const list = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => E.toTimestampMs(b.created_at) - E.toTimestampMs(a.created_at));

    body.innerHTML = `
      ${frozen ? E.renderAlert('Withdrawals are currently frozen or disabled for your account. Existing requests remain visible for tracking.', 'amber') : ''}
      <div class="card mb-2 flex items-center justify-between flex-wrap gap-2">
        <div>
          <h3>Withdrawal Requests</h3>
          <p class="text-sm text-muted">Funds are <strong>never</strong> transferred automatically. Approved repayments are executed and recorded manually after verification.</p>
        </div>
        <button id="inv-new-wd-btn" class="btn btn-primary" ${frozen ? 'disabled' : ''}>+ Request Withdrawal</button>
      </div>
      <div class="stats-grid">
        <div class="card"><h4>Equity Rules</h4><p class="text-xs text-muted mt-1">${E.escapeHtml(rules.Equity || '')}</p></div>
        <div class="card"><h4>Loan Rules</h4><p class="text-xs text-muted mt-1">${E.escapeHtml(rules.Loan || '')}</p></div>
        <div class="card"><h4>Donation Rules</h4><p class="text-xs text-muted mt-1">${E.escapeHtml(rules.Donation || '')}</p></div>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Date</th><th>Category</th><th>Amount</th><th>Status</th><th>Owner Notes / Repayment Ref</th><th>Action</th></tr></thead>
          <tbody>
            ${list.map(w => `
              <tr>
                <td class="text-xs">${E.formatDate(w.created_at)}</td>
                <td>${E.escapeHtml(w.category)}</td>
                <td class="font-semibold">${E.formatINR(w.amount_inr)}</td>
                <td>${E.statusBadge(w.status)}</td>
                <td class="text-xs">
                  ${w.owner_notes ? `<div>${E.escapeHtml(w.owner_notes)}</div>` : ''}
                  ${w.repayment_ref ? `<div class="mono text-success">Ref: ${E.escapeHtml(w.repayment_ref)} (${E.formatDate(w.repayment_date)})</div>` : ''}
                  ${!w.owner_notes && !w.repayment_ref ? '—' : ''}
                </td>
                <td>
                  ${w.status === 'info_required' ? `<button class="btn btn-soft btn-sm" data-wd-resp="${w.id}">Submit Info</button>` : '—'}
                </td>
              </tr>`).join('') || `<tr><td colspan="6">${E.renderEmptyState('No withdrawal requests', 'Submit a request above when needed.')}</td></tr>`}
          </tbody>
        </table>
      </div>
    `;

    const reqBtn = document.getElementById('inv-new-wd-btn');
    if (reqBtn && !frozen) {
      reqBtn.onclick = () => {
        E.openModal('Submit Withdrawal Request', `
          <form id="wd-form" class="flex flex-col gap-2">
            <div class="form-group"><label>Category *</label>
              <select id="wf-cat" class="form-control">
                <option value="Equity">Equity</option>
                <option value="Loan">Loan</option>
                <option value="Donation">Donation</option>
              </select>
            </div>
            <div id="wf-rule-box" class="alert alert-blue text-xs">${E.escapeHtml(rules.Equity || '')}</div>
            <div class="form-group"><label>Requested Amount (INR) *</label><input id="wf-amt" type="number" min="1" step="0.01" class="form-control" required /></div>
            <div class="form-group"><label>Bank / UPI Settlement Details</label><input id="wf-bank" class="form-control" maxlength="500" placeholder="Account holder, bank/IFSC or UPI ID" /></div>
            <div class="form-group"><label>Reason / Justification *</label><textarea id="wf-reason" class="form-control" rows="3" required minlength="5" maxlength="2000"></textarea></div>
            <label class="flex items-start gap-2 text-xs"><input id="wf-ack" type="checkbox" required style="margin-top:0.2rem;" /> I acknowledge that withdrawal eligibility follows my signed agreement and repayment is manually verified by the Owner.</label>
            <div class="flex justify-end gap-2 mt-2">
              <button type="button" class="btn btn-secondary" onclick="EduGM.closeModal()">Cancel</button>
              <button type="submit" class="btn btn-primary">Submit Request</button>
            </div>
          </form>
        `);
        const catSel = document.getElementById('wf-cat');
        catSel.onchange = () => { document.getElementById('wf-rule-box').textContent = rules[catSel.value] || ''; };
        document.getElementById('wd-form').onsubmit = async (e) => {
          e.preventDefault();
          try {
            const amt = Number(document.getElementById('wf-amt').value);
            if (!amt || amt <= 0) throw new Error('Requested amount must be greater than zero.');
            await db.collection('withdrawals').add({
              investor_uid: uid,
              investor_name: String(p.full_name || p.display_name || E.ctx.user.email || 'Investor').slice(0, 120),
              category: catSel.value,
              amount_inr: amt,
              bank_or_upi_details: document.getElementById('wf-bank').value.trim().slice(0, 500),
              reason: document.getElementById('wf-reason').value.trim().slice(0, 2000),
              agreement_acknowledged: true,
              status: 'pending',
              created_at: firebase.firestore.FieldValue.serverTimestamp(),
              updated_at: firebase.firestore.FieldValue.serverTimestamp()
            });
            await E.logAudit('WITHDRAWAL_REQUESTED', 'withdrawals', uid, { category: catSel.value, amount_inr: amt });
            E.closeModal();
            E.showToast('Withdrawal request submitted for Owner review.', 'success');
            await renderInvestorWithdrawals(body);
          } catch (err) {
            E.showToast(E.formatDbError(err, 'request-withdrawal'), 'error');
          }
        };
      };
    }

    body.querySelectorAll('[data-wd-resp]').forEach(btn => {
      const wd = list.find(x => x.id === btn.dataset.wdResp);
      btn.onclick = () => {
        E.openModal('Provide Additional Information', `
          <div class="alert alert-amber mb-2 text-sm"><strong>Owner Request:</strong> ${E.escapeHtml(wd.owner_notes || 'Please clarify your request.')}</div>
          <form id="wd-resp-form" class="flex flex-col gap-2">
            <textarea id="wr-text" class="form-control" rows="3" required maxlength="2000"></textarea>
            <div class="flex justify-end gap-2 mt-2"><button type="submit" class="btn btn-primary">Send Response</button></div>
          </form>
        `, 'narrow');
        document.getElementById('wd-resp-form').onsubmit = async (e) => {
          e.preventDefault();
          try {
            await db.collection('withdrawals').doc(wd.id).update({
              applicant_response: document.getElementById('wr-text').value.trim().slice(0, 2000),
              status: 'pending',
              updated_at: firebase.firestore.FieldValue.serverTimestamp()
            });
            await E.logAudit('WITHDRAWAL_INFO_SUBMITTED', 'withdrawals', uid, { withdrawal_id: wd.id });
            E.closeModal();
            E.showToast('Information sent back to Owner.', 'success');
            await renderInvestorWithdrawals(body);
          } catch (err) {
            E.showToast(E.formatDbError(err, 'withdrawal-response'), 'error');
          }
        };
      };
    });
  }

  // Applicant-only status tracking screen (NO investor access!)
  async function renderApplicantStatus(body) {
    const db = E.ctx.db;
    const uid = E.ctx.user.uid;
    const snap = await db.collection('applications').where('applicant_uid', '==', uid).get();
    const apps = snap.docs.map(d => ({ id: d.id, ...d.data() }));

    if (!apps.length) {
      body.innerHTML = `<div class="card">${E.renderEmptyState('Account Not Yet Activated', 'No active investor application is linked to this account yet. You must apply via an official Owner invitation link and complete verification.')}</div>`;
      return;
    }

    const app = apps.sort((a, b) => E.toTimestampMs(b.created_at) - E.toTimestampMs(a.created_at))[0];
    const isEmailVerified = Boolean(E.ctx.user && E.ctx.user.emailVerified);
    body.innerHTML = `
      <div class="alert alert-blue mb-2">
        Your account currently has <strong>Applicant</strong> status only. Full Investor Dashboard access unlocks strictly after payment verification and explicit Owner confirmation.
      </div>
      ${!isEmailVerified ? `
        <div class="alert alert-amber mb-2 flex items-center justify-between flex-wrap gap-2">
          <span>Your email (<strong>${E.escapeHtml(E.ctx.user.email || '')}</strong>) is pending verification. Your application is still received and waiting for Owner review.</span>
          <div class="flex gap-1">
            <button type="button" id="as-resend-verify" class="btn btn-secondary btn-sm">Send Verification Email</button>
            <button type="button" id="as-refresh-verify" class="btn btn-soft btn-sm">Refresh Status</button>
          </div>
        </div>
      ` : `<div class="alert alert-green mb-2">Firebase email verified: <strong>${E.escapeHtml(E.ctx.user.email || '')}</strong></div>`}
      <div class="card mb-2">
        <div class="flex items-center justify-between flex-wrap gap-2">
          <h3>Application Status: ${E.statusBadge(app.status)}</h3>
          <span class="mono text-xs text-muted">Ref: ${E.escapeHtml(app.id)}</span>
        </div>
        ${E.renderStatusStepper(app.status)}
        <div class="kv-grid mt-2">
          <div><div class="kv-label">Full Name</div><div class="kv-val">${E.escapeHtml(app.full_name)}</div></div>
          <div><div class="kv-label">Category</div><div class="kv-val">${E.escapeHtml(app.category)}</div></div>
          <div><div class="kv-label">Proposed Amount</div><div class="kv-val">${E.formatINR(app.proposed_amount_inr)}</div></div>
          <div><div class="kv-label">Approved Amount</div><div class="kv-val">${app.approved_amount_inr ? E.formatINR(app.approved_amount_inr) : 'Pending Review'}</div></div>
        </div>
        ${app.status === 'Additional Information Required' ? `
          <div class="alert alert-amber mt-3"><div><strong>Owner Requested Additional Information:</strong><br>${E.escapeHtml(app.info_request_message || 'Please provide additional details below.')}</div></div>
          <form id="app-resubmit-form" class="mt-2 flex flex-col gap-2">
            <div class="form-group"><label>Your Response *</label><textarea id="ar-text" class="form-control" rows="3" required maxlength="4000"></textarea></div>
            <div class="form-group"><label>Supporting Document (optional PDF/Image)</label><input id="ar-file" type="file" class="form-control" accept=".pdf,.png,.jpg,.jpeg,.webp" /></div>
            <div class="flex justify-end"><button type="submit" class="btn btn-primary">Resubmit Information</button></div>
          </form>
        ` : ''}
        ${app.status === 'Rejected' && app.owner_notes ? `<div class="alert alert-red mt-3"><strong>Decision Note:</strong> ${E.escapeHtml(app.owner_notes)}</div>` : ''}
      </div>
    `;

    const resendVerifyBtn = document.getElementById('as-resend-verify');
    if (resendVerifyBtn) {
      resendVerifyBtn.onclick = async () => {
        try {
          await E.ctx.user.sendEmailVerification();
          E.showToast('Verification email sent to ' + E.ctx.user.email, 'success');
        } catch (err) { E.showToast(E.getFriendlyAuthError(err), 'error'); }
      };
    }
    const refreshVerifyBtn = document.getElementById('as-refresh-verify');
    if (refreshVerifyBtn) {
      refreshVerifyBtn.onclick = async () => {
        try {
          await E.ctx.user.reload();
          E.ctx.user = E.ctx.auth.currentUser || E.ctx.user;
          await E.ctx.user.getIdToken(true);
          await renderApplicantStatus(body);
        } catch (err) { E.showToast(err.message, 'error'); }
      };
    }

    const resubForm = document.getElementById('app-resubmit-form');
    if (resubForm) {
      resubForm.onsubmit = async (e) => {
        e.preventDefault();
        try {
          let docUrl = app.document_url || '';
          let docName = app.document_name || '';
          const file = document.getElementById('ar-file').files[0];
          if (file) {
            const up = await E.uploadFile(`applications/${uid}`, file);
            docUrl = up.url; docName = up.name;
          }
          await db.collection('applications').doc(app.id).update({
            applicant_response: document.getElementById('ar-text').value.trim().slice(0, 4000),
            document_url: docUrl,
            document_name: String(docName || '').slice(0, 255),
            status: 'Application Submitted',
            updated_at: firebase.firestore.FieldValue.serverTimestamp()
          });
          await E.logAudit('APPLICATION_INFO_RESUBMITTED', 'applications', uid, { application_id: app.id });
          E.showToast('Additional information submitted.', 'success');
          await renderApplicantStatus(body);
        } catch (err) {
          E.showToast(E.formatDbError(err, 'resubmit-info'), 'error');
        }
      };
    }
  }

  E.investorViews = {
    renderInvestorOverview,
    renderInvestorProfile,
    renderInvestorInvestments,
    renderInvestorAgreements,
    renderInvestorNotices,
    renderInvestorMessages,
    renderInvestorWithdrawals,
    renderApplicantStatus
  };
})(window);
