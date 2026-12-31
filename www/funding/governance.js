/* EduGM Portal – Shareholder Voting & Protected Governance Module */
(function (root) {
  'use strict';

  const E = root.EduGM;
  let activeSubtab = 'proposals';

  async function fetchShareholdersDirectory() {
    try {
      const snap = await E.ctx.db.collection('shareholders_public').get();
      return snap.docs.map(d => ({ uid: d.id, ...d.data() }))
        .filter(m => ['owner', 'board_member', 'investor'].includes(m.role) && m.account_status !== 'removed');
    } catch (_) {
      return [];
    }
  }

  function getTotalActiveShare(directory) {
    const sum = (directory || []).reduce((acc, m) => acc + Math.max(0, Number(m.share_percentage || 0)), 0);
    return sum > 0 ? sum : 100;
  }

  async function renderGovernance(container, initialSubtab) {
    if (initialSubtab) activeSubtab = initialSubtab;
    const settings = E.ctx.settings || {};
    const supportMin = Number(settings.proposal_support_min_pct ?? 30);
    const candMin = Math.max(25, Number(settings.owner_candidate_min_share_pct ?? 25));

    container.innerHTML = `
      <div class="subtabs" role="tablist">
        <button class="subtab-btn ${activeSubtab === 'proposals' ? 'active' : ''}" data-gov-tab="proposals">Proposals (${supportMin}% Gate)</button>
        <button class="subtab-btn ${activeSubtab === 'owner_removal' ? 'active' : ''}" data-gov-tab="owner_removal">Owner Removal Vote</button>
        <button class="subtab-btn ${activeSubtab === 'investor_removal' ? 'active' : ''}" data-gov-tab="investor_removal">Investor Removal Vote</button>
        <button class="subtab-btn ${activeSubtab === 'elections' ? 'active' : ''}" data-gov-tab="elections">Owner Election (${candMin}% Min)</button>
        <button class="subtab-btn ${activeSubtab === 'history' ? 'active' : ''}" data-gov-tab="history">My Voting History</button>
      </div>
      <div id="gov-content"><div class="card" style="text-align:center;"><div class="spinner"></div></div></div>
    `;

    container.querySelectorAll('[data-gov-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        activeSubtab = btn.dataset.govTab;
        renderGovernance(container);
      });
    });

    const content = document.getElementById('gov-content');
    const directory = await fetchShareholdersDirectory();
    const totalEligibleShare = getTotalActiveShare(directory);

    if (activeSubtab === 'proposals') await renderProposals(content, directory, totalEligibleShare);
    else if (activeSubtab === 'owner_removal') await renderRemovalVotes(content, 'owner', directory, totalEligibleShare);
    else if (activeSubtab === 'investor_removal') await renderRemovalVotes(content, 'investor', directory, totalEligibleShare);
    else if (activeSubtab === 'elections') await renderElections(content, directory, totalEligibleShare);
    else if (activeSubtab === 'history') await renderVotingHistory(content);

    E.startCountdowns(content);
  }

  // =========================================================
  // 1. SHAREHOLDER PROPOSALS
  // =========================================================
  async function renderProposals(content, directory, totalEligibleShare) {
    const db = E.ctx.db;
    const user = E.ctx.user;
    const profile = E.ctx.profile;
    const settings = E.ctx.settings || {};
    const supportMin = Number(settings.proposal_support_min_pct ?? 30);
    const defaultMajority = Number(settings.majority_threshold_pct ?? 50);
    const canCreate = profile.role === 'owner' || profile.can_create_proposals !== false;

    const snap = await db.collection('proposals').orderBy('created_at', 'desc').get();
    const proposals = [];
    for (const doc of snap.docs) {
      const p = { id: doc.id, ...doc.data() };
      const votesSnap = await db.collection('proposals').doc(doc.id).collection('votes').get();
      let liveYes = 0, liveNo = 0, liveAbs = 0;
      p._myVote = null;
      votesSnap.docs.forEach(vd => {
        const v = vd.data();
        const w = Number(v.share_pct || 0);
        if (v.choice === 'yes') liveYes += w;
        else if (v.choice === 'no') liveNo += w;
        else liveAbs += w;
        if (vd.id === user.uid) p._myVote = v;
      });
      if (votesSnap.size > 0) {
        p.yes_share_pct = Number(liveYes.toFixed(4));
        p.no_share_pct = Number(liveNo.toFixed(4));
        p.abstain_share_pct = Number(liveAbs.toFixed(4));
      }

      // Automatic result evaluation if open and threshold crossed or deadline expired
      if (p.status === 'open') {
        const res = E.computeProposalResult(
          p.yes_share_pct, p.no_share_pct, p.abstain_share_pct,
          E.toTimestampMs(p.ends_at), p.majority_threshold_pct || defaultMajority, totalEligibleShare
        );
        if (res.decided) {
          try {
            await db.collection('proposals').doc(doc.id).update({
              status: res.status,
              result_summary: res.reason,
              declared_at: firebase.firestore.FieldValue.serverTimestamp(),
              updated_at: firebase.firestore.FieldValue.serverTimestamp()
            });
            p.status = res.status;
            p.result_summary = res.reason;
            await E.logAudit('PROPOSAL_RESULT_DECLARED', 'governance', doc.id, { status: res.status, reason: res.reason });
          } catch (_) { /* another viewer may have declared concurrently */ }
        }
      }
      proposals.push(p);
    }

    const cardsHtml = proposals.map(p => {
      const supportPct = Number(p.supporting_share_pct || 0);
      const reqSupport = Number(p.support_threshold_pct || supportMin);
      const supporterUids = Array.isArray(p.supporter_uids) ? p.supporter_uids : [];
      const invitedUids = Array.isArray(p.invited_uids) ? p.invited_uids : [];
      const alreadySupported = supporterUids.includes(user.uid);
      const isCreator = p.created_by === user.uid;
      const isInvited = invitedUids.includes(user.uid);
      const endMs = E.toTimestampMs(p.ends_at);
      const startMs = E.toTimestampMs(p.starts_at);
      const votingWindowOpen = p.status === 'open' && (!startMs || Date.now() >= startMs) && (!endMs || Date.now() < endMs);
      const yes = Number(p.yes_share_pct || 0);
      const no = Number(p.no_share_pct || 0);
      const abs = Number(p.abstain_share_pct || 0);
      const scale = totalEligibleShare > 0 ? totalEligibleShare : 100;

      return `
        <div class="card mb-2">
          <div class="flex items-center justify-between flex-wrap gap-2">
            <div class="flex items-center flex-wrap gap-1">
              <h4>${E.escapeHtml(p.title)}</h4>
              <span class="badge badge-gray">${E.escapeHtml(p.category || 'General')}</span>
              ${E.statusBadge(p.status)}
            </div>
            ${p.status === 'open' && endMs ? `<span class="countdown-pill" data-countdown-end="${endMs}">…</span>` : ''}
          </div>
          <p class="text-sm text-muted mt-1">${E.escapeHtml(p.description)}</p>
          <div class="text-xs text-muted mt-1">
            By <strong>${E.escapeHtml(p.creator_name || 'Shareholder')}</strong> • Majority Required: <strong>${E.escapeHtml(p.majority_threshold_pct || defaultMajority)}%</strong>
            ${startMs ? ` • Starts: ${E.formatDateTime(startMs)}` : ''}
            ${endMs ? ` • Ends: ${E.formatDateTime(endMs)}` : ''}
          </div>

          ${p.status === 'gathering_support' ? `
            <div class="mt-2" style="background:var(--soft-section); padding:0.85rem; border-radius:8px; border:1px solid var(--border-subtle);">
              <div class="flex items-center justify-between text-xs font-semibold mb-1">
                <span>Pre-Vote Support Gate (${supportPct.toFixed(2)}% / ${reqSupport.toFixed(2)}% required)</span>
                <span>${supporterUids.length} supporter(s)</span>
              </div>
              <div class="progress-track"><div class="progress-fill amber" style="width:${Math.min(100, (supportPct / Math.max(1, reqSupport)) * 100)}%;"></div></div>
              <div class="flex items-center flex-wrap gap-2 mt-2">
                ${!alreadySupported ? `<button class="btn btn-primary btn-sm" data-support-prop="${p.id}">${isInvited ? 'Accept Invite &amp; Co-Sponsor' : 'Support Proposal'} (+${E.formatPct(profile.share_percentage)})</button>` : `<span class="badge badge-green">You supported this proposal</span>`}
                ${(isCreator || profile.role === 'owner') ? `<button class="btn btn-soft btn-sm" data-invite-prop="${p.id}">Invite Shareholders</button>` : ''}
              </div>
            </div>
          ` : `
            <div class="mt-2">
              <div class="flex items-center justify-between text-xs mb-1">
                <span class="text-success font-semibold">YES: ${yes.toFixed(2)}%</span>
                <span class="text-danger font-semibold">NO: ${no.toFixed(2)}%</span>
                <span class="text-muted">ABSTAIN: ${abs.toFixed(2)}%</span>
              </div>
              <div class="progress-track" style="display:flex;">
                <div class="progress-fill green" style="width:${Math.min(100, (yes / scale) * 100)}%; border-radius:0;"></div>
                <div class="progress-fill red" style="width:${Math.min(100, (no / scale) * 100)}%; border-radius:0;"></div>
              </div>
              ${p.result_summary ? `<div class="alert ${p.status === 'passed' ? 'alert-green' : 'alert-amber'} mt-2 text-sm">${E.escapeHtml(p.result_summary)}</div>` : ''}
              <div class="flex items-center flex-wrap gap-2 mt-2">
                ${p._myVote ? `<span class="badge badge-blue">Immutable Ballot Cast: ${E.escapeHtml(String(p._myVote.choice).toUpperCase())} (${E.formatPct(p._myVote.share_pct)})</span>` :
                  votingWindowOpen && profile.can_vote !== false ? `
                    <button class="btn btn-success btn-sm" data-vote-prop="${p.id}" data-choice="yes">Vote YES</button>
                    <button class="btn btn-danger btn-sm" data-vote-prop="${p.id}" data-choice="no">Vote NO</button>
                    <button class="btn btn-secondary btn-sm" data-vote-prop="${p.id}" data-choice="abstain">Abstain</button>
                  ` : `<span class="text-xs text-muted">${p.status === 'open' ? (startMs > Date.now() ? 'Voting window has not started yet.' : 'Voting unavailable.') : 'Voting closed.'}</span>`}
              </div>
            </div>
          `}
        </div>
      `;
    }).join('');

    content.innerHTML = `
      <div class="card mb-2 flex items-center justify-between flex-wrap gap-2">
        <div>
          <h3>Shareholder Proposals</h3>
          <p class="text-sm text-muted">Proposals require at least <strong>${supportMin}%</strong> supporting share before voting opens. Ballots are share-weighted and immutable.</p>
        </div>
        ${canCreate ? `<button id="create-proposal-btn" class="btn btn-primary">+ Create Proposal</button>` : `<span class="badge badge-amber">Proposal permission disabled</span>`}
      </div>
      ${cardsHtml || `<div class="card">${E.renderEmptyState('No proposals yet', 'Create the first shareholder proposal to begin governance voting.')}</div>`}
    `;

    const createBtn = document.getElementById('create-proposal-btn');
    if (createBtn) createBtn.onclick = () => openCreateProposalModal(content, directory, totalEligibleShare);

    content.querySelectorAll('[data-support-prop]').forEach(btn => {
      btn.onclick = () => supportProposal(btn.dataset.supportProp, content, directory, totalEligibleShare);
    });
    content.querySelectorAll('[data-invite-prop]').forEach(btn => {
      btn.onclick = () => openInviteShareholdersModal('proposals', btn.dataset.inviteProp, directory, () => renderProposals(content, directory, totalEligibleShare));
    });
    content.querySelectorAll('[data-vote-prop]').forEach(btn => {
      btn.onclick = () => castProposalVote(btn.dataset.voteProp, btn.dataset.choice, content, directory, totalEligibleShare);
    });
  }

  function openCreateProposalModal(content, directory, totalEligibleShare) {
    const settings = E.ctx.settings || {};
    const supportMin = Number(settings.proposal_support_min_pct ?? 30);
    const defaultMaj = Number(settings.majority_threshold_pct ?? 50);
    const myShare = Number(E.ctx.profile.share_percentage || 0);
    const nowMs = Date.now();

    E.openModal('Create Shareholder Proposal', `
      <div class="alert alert-blue mb-2">
        Your current shareholding is <strong>${myShare.toFixed(2)}%</strong>.
        ${myShare >= supportMin
          ? `Because this meets the ${supportMin}% requirement, voting can open immediately on your start date.`
          : `Because this is below ${supportMin}%, the proposal will enter <strong>Gathering Support</strong> so you can invite other shareholders to co-sponsor it.`}
      </div>
      <form id="prop-form" class="flex flex-col gap-2">
        <div class="form-group"><label>Proposal Title *</label><input id="pf-title" class="form-control" required maxlength="200" placeholder="e.g., Approve FY27 Scholarship Budget" /></div>
        <div class="form-group"><label>Category *</label>
          <select id="pf-cat" class="form-control">
            <option>General</option><option>Budget</option><option>Policy</option><option>Funding</option><option>Partnership</option><option>Governance</option>
          </select>
        </div>
        <div class="form-group"><label>Proposal Description &amp; Rationale *</label><textarea id="pf-desc" class="form-control" rows="4" required maxlength="10000"></textarea></div>
        <div class="form-grid">
          <div class="form-group"><label>Start Date &amp; Time *</label><input id="pf-start" type="datetime-local" class="form-control" required value="${E.toLocalInputValue(nowMs)}" /></div>
          <div class="form-group"><label>End Date &amp; Time *</label><input id="pf-end" type="datetime-local" class="form-control" required value="${E.toLocalInputValue(nowMs + 7 * 86400000)}" /></div>
          <div class="form-group"><label>Majority Threshold (% of active share) *</label><input id="pf-maj" type="number" min="1" max="100" step="1" class="form-control" required value="${defaultMaj}" /></div>
        </div>
        <div class="flex justify-end gap-2 mt-2">
          <button type="button" class="btn btn-secondary" onclick="EduGM.closeModal()">Cancel</button>
          <button type="submit" class="btn btn-primary">Publish Proposal</button>
        </div>
      </form>
    `);

    document.getElementById('prop-form').onsubmit = async (e) => {
      e.preventDefault();
      const startsMs = Date.parse(document.getElementById('pf-start').value);
      const endsMs = Date.parse(document.getElementById('pf-end').value);
      if (!startsMs || !endsMs || endsMs <= startsMs) {
        E.showToast('End date/time must be after the start date/time.', 'error');
        return;
      }
      const status = myShare >= supportMin ? 'open' : 'gathering_support';
      const ref = await E.ctx.db.collection('proposals').add({
        title: document.getElementById('pf-title').value.trim(),
        category: document.getElementById('pf-cat').value,
        description: document.getElementById('pf-desc').value.trim(),
        created_by: E.ctx.user.uid,
        creator_name: E.ctx.profile.full_name || E.ctx.profile.display_name || E.ctx.user.email,
        creator_share_pct: myShare,
        supporting_share_pct: myShare,
        supporter_uids: [E.ctx.user.uid],
        invited_uids: [],
        accepted_uids: [E.ctx.user.uid],
        support_threshold_pct: supportMin,
        majority_threshold_pct: Number(document.getElementById('pf-maj').value),
        starts_at: firebase.firestore.Timestamp.fromMillis(startsMs),
        ends_at: firebase.firestore.Timestamp.fromMillis(endsMs),
        status,
        yes_share_pct: 0,
        no_share_pct: 0,
        abstain_share_pct: 0,
        total_voted_share_pct: 0,
        created_at: firebase.firestore.FieldValue.serverTimestamp(),
        updated_at: firebase.firestore.FieldValue.serverTimestamp()
      });
      await E.ctx.db.collection('proposals').doc(ref.id).collection('supports').doc(E.ctx.user.uid).set({
        uid: E.ctx.user.uid,
        display_name: E.ctx.profile.full_name || E.ctx.user.email,
        share_pct: myShare,
        accepted_at: firebase.firestore.FieldValue.serverTimestamp()
      });
      await E.logAudit('PROPOSAL_CREATED', 'governance', ref.id, { status, myShare });
      E.closeModal();
      E.showToast(status === 'open' ? 'Proposal created and opened for voting.' : 'Proposal created in Gathering Support phase.', 'success');
      await renderProposals(content, directory, totalEligibleShare);
    };
  }

  async function supportProposal(propId, content, directory, totalEligibleShare) {
    const db = E.ctx.db;
    const uid = E.ctx.user.uid;
    const myShare = Number(E.ctx.profile.share_percentage || 0);
    E.confirmAction({
      title: 'Co-Sponsor / Support Proposal',
      message: `Add your ${myShare.toFixed(2)}% shareholding weight to support this proposal? Once total support meets the threshold, voting opens automatically.`,
      confirmLabel: 'Confirm Support',
      onConfirm: async () => {
        const ref = db.collection('proposals').doc(propId);
        const snap = await ref.get();
        const p = snap.data();
        const supporters = Array.isArray(p.supporter_uids) ? [...p.supporter_uids] : [];
        if (supporters.includes(uid)) throw new Error('You have already supported this proposal.');
        supporters.push(uid);
        const accepted = Array.isArray(p.accepted_uids) ? [...new Set([...p.accepted_uids, uid])] : [uid];
        const newSupport = Number((Number(p.supporting_share_pct || 0) + myShare).toFixed(4));
        const nextStatus = newSupport >= Number(p.support_threshold_pct || 30) ? 'open' : 'gathering_support';

        const batch = db.batch();
        batch.set(ref.collection('supports').doc(uid), {
          uid,
          display_name: E.ctx.profile.full_name || E.ctx.user.email,
          share_pct: myShare,
          accepted_at: firebase.firestore.FieldValue.serverTimestamp()
        });
        batch.update(ref, {
          supporter_uids: supporters,
          accepted_uids: accepted,
          supporting_share_pct: newSupport,
          status: nextStatus,
          updated_at: firebase.firestore.FieldValue.serverTimestamp()
        });
        await batch.commit();
        await E.logAudit('PROPOSAL_SUPPORTED', 'governance', propId, { newSupport, nextStatus });
        E.showToast(nextStatus === 'open' ? 'Threshold reached! Voting is now open.' : 'Support recorded.', 'success');
        await renderProposals(content, directory, totalEligibleShare);
      }
    });
  }

  function openInviteShareholdersModal(collectionName, docId, directory, onDone) {
    const uid = E.ctx.user.uid;
    const rows = directory.filter(m => m.uid !== uid).map(m => `
      <label class="check-row">
        <span><input type="checkbox" value="${E.escapeHtml(m.uid)}" style="margin-right:0.5rem;" /><strong>${E.escapeHtml(m.display_name || 'Shareholder')}</strong> <span class="badge badge-gray">${E.escapeHtml(m.role)}</span></span>
        <span class="text-xs font-semibold">${E.formatPct(m.share_percentage)}</span>
      </label>
    `).join('');

    E.openModal('Invite Shareholders to Support', `
      <p class="text-sm text-muted mb-2">Select shareholders to invite to co-sponsor this item (no private contact details are shown).</p>
      <div class="check-list" id="inv-sh-list">${rows || '<p class="text-sm text-muted">No other active shareholders found.</p>'}</div>
      <div class="flex justify-end gap-2 mt-3">
        <button type="button" class="btn btn-secondary" onclick="EduGM.closeModal()">Cancel</button>
        <button type="button" id="inv-sh-save" class="btn btn-primary">Send Invitations</button>
      </div>
    `);

    document.getElementById('inv-sh-save').onclick = async () => {
      const picked = [...document.querySelectorAll('#inv-sh-list input:checked')].map(i => i.value);
      if (!picked.length) { E.showToast('Select at least one shareholder.', 'error'); return; }
      const ref = E.ctx.db.collection(collectionName).doc(docId);
      const snap = await ref.get();
      const existing = Array.isArray(snap.data().invited_uids) ? snap.data().invited_uids : [];
      const merged = [...new Set([...existing, ...picked])];
      await ref.update({ invited_uids: merged, updated_at: firebase.firestore.FieldValue.serverTimestamp() });
      await E.logAudit('SHAREHOLDERS_INVITED_TO_VOTE', 'governance', docId, { collectionName, count: picked.length });
      E.closeModal();
      E.showToast(`Invited ${picked.length} shareholder(s).`, 'success');
      if (onDone) await onDone();
    };
  }

  async function castProposalVote(propId, choice, content, directory, totalEligibleShare) {
    const db = E.ctx.db;
    const uid = E.ctx.user.uid;
    const myShare = Number(E.ctx.profile.share_percentage || 0);
    E.confirmAction({
      title: `Confirm Immutable Ballot: ${choice.toUpperCase()}`,
      message: `You are casting a permanent, share-weighted ballot (${myShare.toFixed(2)}% share). You cannot change or delete your vote after submission.`,
      confirmLabel: `Cast ${choice.toUpperCase()} Ballot`,
      danger: choice === 'no',
      onConfirm: async () => {
        const ref = db.collection('proposals').doc(propId);
        await ref.collection('votes').doc(uid).set({
          uid,
          choice,
          share_pct: myShare,
          voted_at: firebase.firestore.FieldValue.serverTimestamp()
        });
        const votesSnap = await ref.collection('votes').get();
        let yes = 0, no = 0, abs = 0;
        votesSnap.docs.forEach(d => {
          const v = d.data();
          const w = Number(v.share_pct || 0);
          if (v.choice === 'yes') yes += w;
          else if (v.choice === 'no') no += w;
          else abs += w;
        });
        const pData = (await ref.get()).data();
        const result = E.computeProposalResult(
          yes, no, abs, E.toTimestampMs(pData.ends_at),
          pData.majority_threshold_pct || 50, totalEligibleShare
        );
        const upd = {
          yes_share_pct: Number(yes.toFixed(4)),
          no_share_pct: Number(no.toFixed(4)),
          abstain_share_pct: Number(abs.toFixed(4)),
          total_voted_share_pct: result.totalVoted,
          updated_at: firebase.firestore.FieldValue.serverTimestamp()
        };
        if (result.decided) {
          upd.status = result.status;
          upd.result_summary = result.reason;
          upd.declared_at = firebase.firestore.FieldValue.serverTimestamp();
        }
        try {
          await ref.update(upd);
        } catch (err) {
          if (err && err.code !== 'permission-denied') throw err;
        }
        await E.logAudit('PROPOSAL_VOTE_CAST', 'governance', propId, { choice, share_pct: myShare, resultStatus: result.status });
        E.showToast(result.decided ? `Ballot recorded! Projected result: ${result.status.toUpperCase()} (pending official tally).` : 'Immutable ballot recorded.', 'success');
        await renderProposals(content, directory, totalEligibleShare);
      }
    });
  }

  // =========================================================
  // 2 & 3. PROTECTED REMOVAL VOTES (OWNER & INVESTOR)
  // =========================================================
  async function renderRemovalVotes(content, targetType, directory, totalEligibleShare) {
    const db = E.ctx.db;
    const user = E.ctx.user;
    const profile = E.ctx.profile;
    const isOwnerTarget = targetType === 'owner';

    const snap = await db.collection('removal_votes').where('target_type', '==', targetType).orderBy('created_at', 'desc').get()
      .catch(async () => {
        const all = await db.collection('removal_votes').get();
        return {
          docs: all.docs
            .filter(d => d.data().target_type === targetType)
            .sort((a, b) => E.toTimestampMs(b.data().created_at) - E.toTimestampMs(a.data().created_at))
        };
      });

    const items = [];
    for (const doc of snap.docs) {
      const r = { id: doc.id, ...doc.data() };
      const voteDoc = await db.collection('removal_votes').doc(doc.id).collection('votes').doc(user.uid).get();
      r._myVote = voteDoc.exists ? voteDoc.data() : null;

      if (r.status === 'open') {
        const res = E.computeProposalResult(
          r.yes_share_pct, r.no_share_pct, r.abstain_share_pct,
          E.toTimestampMs(r.ends_at), r.majority_threshold_pct || 50, totalEligibleShare
        );
        if (res.decided) {
          try {
            await db.collection('removal_votes').doc(doc.id).update({
              status: res.status,
              result_summary: res.reason,
              declared_at: firebase.firestore.FieldValue.serverTimestamp(),
              updated_at: firebase.firestore.FieldValue.serverTimestamp()
            });
            r.status = res.status;
            r.result_summary = res.reason;
          } catch (_) {}
        }
      }
      items.push(r);
    }

    const cardsHtml = items.map(r => {
      const endMs = E.toTimestampMs(r.ends_at);
      const supportPct = Number(r.supporting_share_pct || 0);
      const reqSupport = Number(r.support_threshold_pct || 30);
      const supporters = Array.isArray(r.supporter_uids) ? r.supporter_uids : [];
      const alreadySupported = supporters.includes(user.uid);
      const proofUrl = E.safeUrl(r.proof_url);
      const canApplyRole = r.status === 'passed' && !r.role_applied && (isOwnerTarget || profile.role === 'owner');
      const yes = Number(r.yes_share_pct || 0);
      const no = Number(r.no_share_pct || 0);
      const scale = totalEligibleShare > 0 ? totalEligibleShare : 100;

      return `
        <div class="card mb-2" style="border-left:4px solid ${r.status === 'passed' ? '#10B981' : '#DC2626'};">
          <div class="flex items-center justify-between flex-wrap gap-2">
            <div class="flex items-center flex-wrap gap-1">
              <h4>Remove ${isOwnerTarget ? 'Owner' : 'Investor'}: ${E.escapeHtml(r.target_name || 'Member')}</h4>
              <span class="badge badge-dark">${E.escapeHtml(r.allegation_category)}</span>
              ${E.statusBadge(r.status)}
            </div>
            ${r.status === 'open' && endMs ? `<span class="countdown-pill" data-countdown-end="${endMs}">…</span>` : ''}
          </div>
          <div class="kv-grid mt-2">
            <div><div class="kv-label">Formal Allegation</div><div class="text-sm mt-1">${E.escapeHtml(r.allegation_text)}</div></div>
            <div>
              <div class="kv-label">Documentary Proof</div>
              <div class="text-sm mt-1">${E.escapeHtml(r.proof_description)}</div>
              ${proofUrl ? `<button type="button" class="btn btn-soft btn-sm mt-1" onclick="EduGM.openSignedDocument('${E.escapeHtml(proofUrl)}')">View Proof File ↗</button>` : ''}
            </div>
          </div>
          ${r.status === 'gathering_support' ? `
            <div class="mt-2">
              <div class="text-xs font-semibold mb-1">Support Required: ${supportPct.toFixed(2)}% / ${reqSupport.toFixed(2)}%</div>
              <div class="progress-track"><div class="progress-fill amber" style="width:${Math.min(100, (supportPct / Math.max(1, reqSupport)) * 100)}%;"></div></div>
              <div class="flex gap-2 mt-2">
                ${!alreadySupported ? `<button class="btn btn-primary btn-sm" data-support-rem="${r.id}">Co-Sponsor Filing (+${E.formatPct(profile.share_percentage)})</button>` : `<span class="badge badge-green">Co-Sponsored</span>`}
                <button class="btn btn-soft btn-sm" data-invite-rem="${r.id}">Invite Shareholders</button>
              </div>
            </div>
          ` : `
            <div class="mt-2">
              <div class="flex items-center justify-between text-xs mb-1">
                <span class="text-success font-semibold">YES (Remove): ${yes.toFixed(2)}%</span>
                <span class="text-danger font-semibold">NO (Keep): ${no.toFixed(2)}%</span>
                <span class="text-muted">Target Share: ${E.formatPct(r.target_share_pct)}</span>
              </div>
              <div class="progress-track" style="display:flex;">
                <div class="progress-fill green" style="width:${Math.min(100, (yes / scale) * 100)}%; border-radius:0;"></div>
                <div class="progress-fill red" style="width:${Math.min(100, (no / scale) * 100)}%; border-radius:0;"></div>
              </div>
              ${r.result_summary ? `<div class="alert alert-blue mt-2 text-sm">${E.escapeHtml(r.result_summary)}</div>` : ''}
              <div class="flex items-center flex-wrap gap-2 mt-2">
                ${r._myVote ? `<span class="badge badge-blue">Ballot Cast: ${E.escapeHtml(String(r._myVote.choice).toUpperCase())}</span>` :
                  r.status === 'open' && profile.can_vote !== false ? `
                    <button class="btn btn-danger btn-sm" data-vote-rem="${r.id}" data-choice="yes">Vote YES (Remove)</button>
                    <button class="btn btn-secondary btn-sm" data-vote-rem="${r.id}" data-choice="no">Vote NO (Retain)</button>
                    <button class="btn btn-secondary btn-sm" data-vote-rem="${r.id}" data-choice="abstain">Abstain</button>
                  ` : ''}
                ${canApplyRole ? `<button class="btn btn-primary btn-sm" data-apply-rem="${r.id}">Apply Validated Role Change</button>` : ''}
                ${r.role_applied ? `<span class="badge badge-green">Role Change Applied (Records &amp; Equity Preserved)</span>` : ''}
              </div>
            </div>
          `}
        </div>
      `;
    }).join('');

    content.innerHTML = `
      <div class="card mb-2">
        <div class="flex items-center justify-between flex-wrap gap-2">
          <div>
            <h3>${isOwnerTarget ? 'Protected Owner Removal Vote' : 'Protected Investor Removal Vote'}</h3>
            <p class="text-sm text-muted mt-1">
              ${isOwnerTarget
                ? 'The current Owner <strong>can participate</strong> in this vote. Successful removal changes the Owner\'s portal role to <strong>Board Member</strong> without automatically cancelling legal equity.'
                : 'No invested shareholder can be removed without a formal vote supported by a <strong>proper allegation and documentary proof</strong>. Historical agreements and financial records are always preserved.'}
            </p>
          </div>
          <button id="file-removal-btn" class="btn btn-danger">+ File Removal Motion with Proof</button>
        </div>
      </div>
      ${cardsHtml || `<div class="card">${E.renderEmptyState(`No ${isOwnerTarget ? 'owner' : 'investor'} removal votes`, 'Filing requires a written allegation and documentary proof.')}</div>`}
    `;

    document.getElementById('file-removal-btn').onclick = () => openFileRemovalModal(content, targetType, directory, totalEligibleShare);
    content.querySelectorAll('[data-support-rem]').forEach(btn => {
      btn.onclick = () => supportRemovalVote(btn.dataset.supportRem, content, targetType, directory, totalEligibleShare);
    });
    content.querySelectorAll('[data-invite-rem]').forEach(btn => {
      btn.onclick = () => openInviteShareholdersModal('removal_votes', btn.dataset.inviteRem, directory, () => renderRemovalVotes(content, targetType, directory, totalEligibleShare));
    });
    content.querySelectorAll('[data-vote-rem]').forEach(btn => {
      btn.onclick = () => castRemovalVote(btn.dataset.voteRem, btn.dataset.choice, content, targetType, directory, totalEligibleShare);
    });
    content.querySelectorAll('[data-apply-rem]').forEach(btn => {
      btn.onclick = () => applyRemovalRoleChange(btn.dataset.applyRem, content, targetType, directory, totalEligibleShare);
    });
  }

  function openFileRemovalModal(content, targetType, directory, totalEligibleShare) {
    const isOwnerTarget = targetType === 'owner';
    const candidates = directory.filter(m => isOwnerTarget ? m.role === 'owner' : ['investor', 'board_member'].includes(m.role));
    if (!candidates.length) {
      E.showToast(`No eligible ${isOwnerTarget ? 'Owner' : 'invested shareholder'} found to target.`, 'error');
      return;
    }
    const settings = E.ctx.settings || {};
    const supportMin = Number(settings.proposal_support_min_pct ?? 30);
    const defaultMaj = Number(settings.majority_threshold_pct ?? 50);
    const myShare = Number(E.ctx.profile.share_percentage || 0);
    const nowMs = Date.now();

    E.openModal(`File ${isOwnerTarget ? 'Owner' : 'Investor'} Removal Motion`, `
      <div class="alert alert-amber mb-2">
        Mandatory evidence rule: filings without a formal allegation (min 20 chars) and documentary proof (min 10 chars) are blocked by both application logic and Firestore Security Rules.
      </div>
      <form id="rem-form" class="flex flex-col gap-2">
        <div class="form-group">
          <label>Target Shareholder *</label>
          <select id="rf-target" class="form-control" required>
            ${candidates.map(c => `<option value="${E.escapeHtml(c.uid)}" data-name="${E.escapeHtml(c.display_name || c.role)}" data-share="${Number(c.share_percentage || 0)}">${E.escapeHtml(c.display_name || 'Member')} (${E.escapeHtml(c.role)} • ${E.formatPct(c.share_percentage)})</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label>Allegation Category *</label>
          <select id="rf-cat" class="form-control" required>
            ${E.ALLEGATION_CATEGORIES.map(c => `<option>${E.escapeHtml(c)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label>Detailed Allegation (min 20 characters) *</label>
          <textarea id="rf-text" class="form-control" rows="4" required minlength="20" placeholder="State the specific factual allegation, dates, and violated agreement clauses…"></textarea>
        </div>
        <div class="form-group">
          <label>Proof Description (min 10 characters) *</label>
          <textarea id="rf-proof-desc" class="form-control" rows="2" required minlength="10" placeholder="Describe the attached proof document or verifiable evidence…"></textarea>
        </div>
        <div class="form-grid">
          <div class="form-group"><label>Upload Proof Document (PDF/Image)</label><input id="rf-proof-file" type="file" class="form-control" accept=".pdf,.png,.jpg,.jpeg,.webp" /></div>
          <div class="form-group"><label>Or External Proof URL (https://)</label><input id="rf-proof-url" type="url" class="form-control" placeholder="https://..." /></div>
        </div>
        <div class="form-grid">
          <div class="form-group"><label>Start Date/Time *</label><input id="rf-start" type="datetime-local" class="form-control" required value="${E.toLocalInputValue(nowMs)}" /></div>
          <div class="form-group"><label>End Date/Time *</label><input id="rf-end" type="datetime-local" class="form-control" required value="${E.toLocalInputValue(nowMs + 7 * 86400000)}" /></div>
          <div class="form-group"><label>Majority Threshold % *</label><input id="rf-maj" type="number" min="1" max="100" class="form-control" required value="${defaultMaj}" /></div>
        </div>
        <div class="flex justify-end gap-2 mt-2">
          <button type="button" class="btn btn-secondary" onclick="EduGM.closeModal()">Cancel</button>
          <button id="rf-submit" type="submit" class="btn btn-danger">Submit Protected Removal Motion</button>
        </div>
      </form>
    `, 'wide');

    document.getElementById('rem-form').onsubmit = async (e) => {
      e.preventDefault();
      const sel = document.getElementById('rf-target');
      const targetUid = sel.value;
      const opt = sel.options[sel.selectedIndex];
      const cat = document.getElementById('rf-cat').value;
      const text = document.getElementById('rf-text').value.trim();
      const proofDesc = document.getElementById('rf-proof-desc').value.trim();
      let proofUrl = document.getElementById('rf-proof-url').value.trim();
      const check = E.validateRemovalFiling(targetType, cat, text, proofDesc, proofUrl);
      if (!check.ok) { E.showToast(check.error, 'error'); return; }

      const btn = document.getElementById('rf-submit');
      btn.disabled = true;
      btn.textContent = 'Submitting…';
      try {
        const file = document.getElementById('rf-proof-file').files[0];
        let proofFileName = '';
        if (file) {
          const uploaded = await E.uploadFile(`governance_proofs/${targetType}_${Date.now()}`, file);
          proofUrl = uploaded.url;
          proofFileName = uploaded.name;
        }
        const startsMs = Date.parse(document.getElementById('rf-start').value);
        const endsMs = Date.parse(document.getElementById('rf-end').value);
        if (!startsMs || !endsMs || endsMs <= startsMs) throw new Error('End date must be after start date.');

        const status = myShare >= supportMin ? 'open' : 'gathering_support';
        const ref = await E.ctx.db.collection('removal_votes').add({
          target_type: targetType,
          target_uid: targetUid,
          target_name: opt.dataset.name,
          target_share_pct: Number(opt.dataset.share || 0),
          allegation_category: cat,
          allegation_text: text,
          proof_description: proofDesc,
          proof_url: proofUrl || '',
          proof_file_name: proofFileName,
          created_by: E.ctx.user.uid,
          creator_name: E.ctx.profile.full_name || E.ctx.user.email,
          supporting_share_pct: myShare,
          supporter_uids: [E.ctx.user.uid],
          invited_uids: [],
          support_threshold_pct: supportMin,
          majority_threshold_pct: Number(document.getElementById('rf-maj').value),
          starts_at: firebase.firestore.Timestamp.fromMillis(startsMs),
          ends_at: firebase.firestore.Timestamp.fromMillis(endsMs),
          status,
          yes_share_pct: 0,
          no_share_pct: 0,
          abstain_share_pct: 0,
          total_voted_share_pct: 0,
          role_applied: false,
          created_at: firebase.firestore.FieldValue.serverTimestamp(),
          updated_at: firebase.firestore.FieldValue.serverTimestamp()
        });
        await E.logAudit(`${targetType.toUpperCase()}_REMOVAL_MOTION_FILED`, 'governance', targetUid, { vote_id: ref.id, allegation_category: cat });
        E.closeModal();
        E.showToast('Removal motion filed with documented allegation and proof.', 'success');
        await renderRemovalVotes(content, targetType, directory, totalEligibleShare);
      } catch (err) {
        E.showToast(err.message, 'error');
        btn.disabled = false;
        btn.textContent = 'Submit Protected Removal Motion';
      }
    };
  }

  async function supportRemovalVote(voteId, content, targetType, directory, totalEligibleShare) {
    const db = E.ctx.db;
    const uid = E.ctx.user.uid;
    const myShare = Number(E.ctx.profile.share_percentage || 0);
    E.confirmAction({
      title: 'Co-Sponsor Removal Motion',
      message: `Add your ${myShare.toFixed(2)}% share weight to support opening this removal vote?`,
      confirmLabel: 'Co-Sponsor',
      onConfirm: async () => {
        const ref = db.collection('removal_votes').doc(voteId);
        const snap = await ref.get();
        const r = snap.data();
        const supporters = [...new Set([...(r.supporter_uids || []), uid])];
        const newSupport = Number((Number(r.supporting_share_pct || 0) + myShare).toFixed(4));
        const nextStatus = newSupport >= Number(r.support_threshold_pct || 30) ? 'open' : 'gathering_support';
        const batch = db.batch();
        batch.set(ref.collection('supports').doc(uid), { uid, share_pct: myShare, accepted_at: firebase.firestore.FieldValue.serverTimestamp() });
        batch.update(ref, { supporter_uids: supporters, supporting_share_pct: newSupport, status: nextStatus, updated_at: firebase.firestore.FieldValue.serverTimestamp() });
        await batch.commit();
        await E.logAudit('REMOVAL_MOTION_SUPPORTED', 'governance', voteId, { newSupport, nextStatus });
        E.showToast(nextStatus === 'open' ? 'Threshold reached! Removal vote is now open.' : 'Support recorded.', 'success');
        await renderRemovalVotes(content, targetType, directory, totalEligibleShare);
      }
    });
  }

  async function castRemovalVote(voteId, choice, content, targetType, directory, totalEligibleShare) {
    const db = E.ctx.db;
    const uid = E.ctx.user.uid;
    const myShare = Number(E.ctx.profile.share_percentage || 0);
    E.confirmAction({
      title: `Confirm Removal Ballot: ${choice.toUpperCase()}`,
      message: `Your immutable ballot carries ${myShare.toFixed(2)}% shareholding weight.`,
      confirmLabel: `Cast ${choice.toUpperCase()} Ballot`,
      danger: choice === 'yes',
      onConfirm: async () => {
        const ref = db.collection('removal_votes').doc(voteId);
        await ref.collection('votes').doc(uid).set({ uid, choice, share_pct: myShare, voted_at: firebase.firestore.FieldValue.serverTimestamp() });
        const votesSnap = await ref.collection('votes').get();
        let yes = 0, no = 0, abs = 0;
        votesSnap.docs.forEach(d => {
          const v = d.data();
          const w = Number(v.share_pct || 0);
          if (v.choice === 'yes') yes += w; else if (v.choice === 'no') no += w; else abs += w;
        });
        const rData = (await ref.get()).data();
        const res = E.computeProposalResult(yes, no, abs, E.toTimestampMs(rData.ends_at), rData.majority_threshold_pct || 50, totalEligibleShare);
        const upd = {
          yes_share_pct: Number(yes.toFixed(4)),
          no_share_pct: Number(no.toFixed(4)),
          abstain_share_pct: Number(abs.toFixed(4)),
          total_voted_share_pct: res.totalVoted,
          updated_at: firebase.firestore.FieldValue.serverTimestamp()
        };
        if (res.decided) {
          upd.status = res.status;
          upd.result_summary = res.reason;
          upd.declared_at = firebase.firestore.FieldValue.serverTimestamp();
        }
        try {
          await ref.update(upd);
        } catch (err) {
          if (err && err.code !== 'permission-denied') throw err;
        }
        await E.logAudit('REMOVAL_VOTE_CAST', 'governance', voteId, { choice, share_pct: myShare, status: res.status });
        E.showToast(res.decided ? `Immutable ballot recorded! Projected outcome: ${res.status.toUpperCase()} (finalized by server adjudication).` : 'Immutable ballot recorded.', 'success');
        await renderRemovalVotes(content, targetType, directory, totalEligibleShare);
      }
    });
  }

  async function applyRemovalRoleChange(voteId, content, targetType, directory, totalEligibleShare) {
    const db = E.ctx.db;
    const snap = await db.collection('removal_votes').doc(voteId).get();
    const r = snap.data();
    const nextRole = targetType === 'owner' ? 'board_member' : 'removed';

    E.confirmAction({
      title: 'Apply Validated Governance Role Change',
      message: `Update ${r.target_name}'s portal role to "${nextRole}" per passed removal vote? Legal equity, signed agreements, and financial records will be preserved.`,
      confirmLabel: 'Apply Role Change',
      danger: true,
      onConfirm: async () => {
        const batch = db.batch();
        const userPatch = targetType === 'owner'
          ? { role: 'board_member', former_owner: true, governance_event_id: voteId, updated_at: firebase.firestore.FieldValue.serverTimestamp() }
          : { role: 'removed', account_status: 'suspended', removal_vote_id: voteId, updated_at: firebase.firestore.FieldValue.serverTimestamp() };
        batch.update(db.collection('users').doc(r.target_uid), userPatch);
        batch.update(db.collection('shareholders_public').doc(r.target_uid), {
          role: nextRole,
          governance_event_id: voteId,
          ...(targetType === 'investor' ? { account_status: 'removed' } : {}),
          updated_at: firebase.firestore.FieldValue.serverTimestamp()
        });
        batch.set(db.collection('share_allocations').doc(), {
          target_uid: r.target_uid,
          target_name: r.target_name,
          previous_share_pct: Number(r.target_share_pct || 0),
          new_share_pct: Number(r.target_share_pct || 0),
          delta_pct: 0,
          change_type: 'governance_role_change',
          governance_event_id: voteId,
          reason: `Passed ${targetType} removal vote (${voteId}): role changed to ${nextRole}; equity preserved.`,
          actor_uid: E.ctx.user.uid,
          created_at: firebase.firestore.FieldValue.serverTimestamp()
        });
        batch.update(db.collection('removal_votes').doc(voteId), { role_applied: true, updated_at: firebase.firestore.FieldValue.serverTimestamp() });
        await batch.commit();
        await E.logAudit('GOVERNANCE_ROLE_CHANGED', 'governance', r.target_uid, { voteId, nextRole, equity_preserved: true });
        E.showToast(`Role updated to ${nextRole}. Equity and records preserved.`, 'success');
        await renderRemovalVotes(content, targetType, await fetchShareholdersDirectory(), totalEligibleShare);
      }
    });
  }

  // =========================================================
  // 4. BOARD MEMBER TO OWNER ELECTION (MIN 25% ELIGIBILITY)
  // =========================================================
  async function renderElections(content, directory, totalEligibleShare) {
    const db = E.ctx.db;
    const user = E.ctx.user;
    const profile = E.ctx.profile;
    const settings = E.ctx.settings || {};
    const minShare = Math.max(25, Number(settings.owner_candidate_min_share_pct ?? 25));

    const snap = await db.collection('governance_elections').orderBy('created_at', 'desc').get();
    const elections = [];
    for (const doc of snap.docs) {
      const el = { id: doc.id, ...doc.data() };
      const votesSnap = await db.collection('governance_elections').doc(doc.id).collection('votes').get();
      el._votes = votesSnap.docs.map(v => ({ uid: v.id, ...v.data() }));
      el._myVote = el._votes.find(v => v.uid === user.uid) || null;
      const calc = E.computeElectionResult(
        el.candidates || [], el._votes, E.toTimestampMs(el.ends_at),
        el.majority_threshold_pct || 50, totalEligibleShare
      );
      el._calc = calc;
      if (el.status === 'open' && calc.decided) {
        try {
          await db.collection('governance_elections').doc(doc.id).update({
            status: calc.status,
            winner_uid: calc.winner ? calc.winner.uid : null,
            winner_name: calc.winner ? calc.winner.display_name : null,
            winner_share_pct: calc.winner ? calc.winner.votes_share_pct : 0,
            total_voted_share_pct: calc.totalVoted,
            result_summary: calc.reason,
            declared_at: firebase.firestore.FieldValue.serverTimestamp(),
            updated_at: firebase.firestore.FieldValue.serverTimestamp()
          });
          el.status = calc.status;
          el.winner_uid = calc.winner ? calc.winner.uid : null;
          el.winner_name = calc.winner ? calc.winner.display_name : null;
          el.result_summary = calc.reason;
        } catch (_) {}
      }
      elections.push(el);
    }

    const eligibleMembers = directory.filter(m => Number(m.share_percentage || 0) >= minShare);

    const cardsHtml = elections.map(el => {
      const endMs = E.toTimestampMs(el.ends_at);
      const candidates = el._calc.ranked || [];
      const alreadyNominated = candidates.some(c => c.uid === user.uid);
      const myEligible = Number(profile.share_percentage || 0) >= Number(el.min_candidate_share_pct || minShare);
      const canApplyWinner = el.status === 'passed' && el.winner_uid && !el.role_applied;

      return `
        <div class="card mb-2">
          <div class="flex items-center justify-between flex-wrap gap-2">
            <div class="flex items-center gap-1 flex-wrap">
              <h4>${E.escapeHtml(el.title)}</h4>
              ${E.statusBadge(el.status)}
            </div>
            ${['open', 'nominations'].includes(el.status) && endMs ? `<span class="countdown-pill" data-countdown-end="${endMs}">…</span>` : ''}
          </div>
          <p class="text-sm text-muted mt-1">${E.escapeHtml(el.description || '')}</p>
          <div class="text-xs text-muted mt-1">Min Candidate Share: <strong>${E.escapeHtml(el.min_candidate_share_pct || minShare)}%</strong> • Majority Required: <strong>&gt;${E.escapeHtml(el.majority_threshold_pct || 50)}%</strong> • Deadline: ${E.formatDateTime(endMs)}</div>

          <div class="mt-2">
            ${candidates.map(c => `
              <div style="border:1px solid var(--border-subtle); border-radius:8px; padding:0.75rem; margin-bottom:0.5rem;">
                <div class="flex items-center justify-between flex-wrap gap-2">
                  <div>
                    <strong>${E.escapeHtml(c.display_name)}</strong>
                    <span class="badge badge-gray">${E.formatPct(c.share_percentage)} held</span>
                    ${el.winner_uid === c.uid ? `<span class="badge badge-green">Winner</span>` : ''}
                  </div>
                  <div class="flex items-center gap-2">
                    <span class="text-xs font-semibold">${Number(c.votes_share_pct || 0).toFixed(2)}% votes</span>
                    ${el.status === 'open' && !el._myVote && profile.can_vote !== false
                      ? `<button class="btn btn-primary btn-sm" data-vote-elec="${el.id}" data-cand="${E.escapeHtml(c.uid)}" data-cand-name="${E.escapeHtml(c.display_name)}">Vote</button>`
                      : ''}
                  </div>
                </div>
                <div class="progress-track mt-1"><div class="progress-fill" style="width:${Math.min(100, (Number(c.votes_share_pct || 0) / Math.max(1, totalEligibleShare)) * 100)}%;"></div></div>
              </div>
            `).join('') || `<p class="text-sm text-muted">No candidates nominated yet.</p>`}
          </div>

          ${el.result_summary ? `<div class="alert ${el.status === 'passed' ? 'alert-green' : 'alert-amber'} mt-2 text-sm">${E.escapeHtml(el.result_summary)}</div>` : ''}
          <div class="flex items-center flex-wrap gap-2 mt-2">
            ${el._myVote ? `<span class="badge badge-blue">Your immutable ballot has been recorded (${E.formatPct(el._myVote.share_pct)})</span>` : ''}
            ${el.status === 'nominations' && myEligible && !alreadyNominated ? `<button class="btn btn-soft btn-sm" data-self-nom="${el.id}">Self-Nominate</button>` : ''}
            ${el.status === 'nominations' ? `<button class="btn btn-secondary btn-sm" data-member-nom="${el.id}">Nominate Eligible Member</button>` : ''}
            ${el.status === 'nominations' && (el.created_by === user.uid || profile.role === 'owner') && candidates.length > 0 ? `<button class="btn btn-primary btn-sm" data-open-elec="${el.id}">Open Voting</button>` : ''}
            ${canApplyWinner ? `<button class="btn btn-success btn-sm" data-apply-elec="${el.id}">Apply Owner Role Transition</button>` : ''}
            ${el.role_applied ? `<span class="badge badge-green">Owner Role Updated</span>` : ''}
          </div>
        </div>
      `;
    }).join('');

    content.innerHTML = `
      <div class="card mb-2 flex items-center justify-between flex-wrap gap-2">
        <div>
          <h3>Board Member → Owner Election</h3>
          <p class="text-sm text-muted mt-1">Only shareholders holding at least <strong>${minShare}%</strong> equity are eligible as Owner candidates (${eligibleMembers.length} currently eligible). No winner is declared if the required majority is not met by the deadline.</p>
        </div>
        <button id="new-election-btn" class="btn btn-primary">+ New Owner Election</button>
      </div>
      ${cardsHtml || `<div class="card">${E.renderEmptyState('No Owner elections yet', 'Start an election to nominate eligible shareholders holding ≥25% equity.')}</div>`}
    `;

    document.getElementById('new-election-btn').onclick = () => openNewElectionModal(content, directory, totalEligibleShare, minShare);
    content.querySelectorAll('[data-self-nom]').forEach(btn => {
      btn.onclick = () => nominateCandidate(btn.dataset.selfNom, {
        uid: user.uid, display_name: profile.full_name || profile.display_name || user.email, share_percentage: Number(profile.share_percentage || 0)
      }, content, directory, totalEligibleShare);
    });
    content.querySelectorAll('[data-member-nom]').forEach(btn => {
      btn.onclick = () => openMemberNominateModal(btn.dataset.memberNom, eligibleMembers, content, directory, totalEligibleShare);
    });
    content.querySelectorAll('[data-open-elec]').forEach(btn => {
      btn.onclick = async () => {
        await db.collection('governance_elections').doc(btn.dataset.openElec).update({ status: 'open', updated_at: firebase.firestore.FieldValue.serverTimestamp() });
        await E.logAudit('ELECTION_OPENED', 'governance', btn.dataset.openElec, {});
        E.showToast('Election voting opened.', 'success');
        await renderElections(content, directory, totalEligibleShare);
      };
    });
    content.querySelectorAll('[data-vote-elec]').forEach(btn => {
      btn.onclick = () => castElectionVote(btn.dataset.voteElec, btn.dataset.cand, btn.dataset.candName, content, directory, totalEligibleShare);
    });
    content.querySelectorAll('[data-apply-elec]').forEach(btn => {
      btn.onclick = () => applyElectionWinner(btn.dataset.applyElec, content, directory, totalEligibleShare);
    });
  }

  function openNewElectionModal(content, directory, totalEligibleShare, minShare) {
    const defaultMaj = Number((E.ctx.settings && E.ctx.settings.majority_threshold_pct) ?? 50);
    const nowMs = Date.now();
    E.openModal('Start Board → Owner Election', `
      <form id="el-form" class="flex flex-col gap-2">
        <div class="form-group"><label>Election Title *</label><input id="ef-title" class="form-control" required placeholder="e.g., 2027 EduGM Owner Election" /></div>
        <div class="form-group"><label>Description</label><textarea id="ef-desc" class="form-control" rows="3"></textarea></div>
        <div class="form-grid">
          <div class="form-group"><label>Voting Start *</label><input id="ef-start" type="datetime-local" class="form-control" required value="${E.toLocalInputValue(nowMs)}" /></div>
          <div class="form-group"><label>Deadline *</label><input id="ef-end" type="datetime-local" class="form-control" required value="${E.toLocalInputValue(nowMs + 7 * 86400000)}" /></div>
          <div class="form-group"><label>Min Candidate Share % (≥25%)</label><input id="ef-min" type="number" min="25" max="100" class="form-control" required value="${minShare}" /></div>
          <div class="form-group"><label>Required Majority %</label><input id="ef-maj" type="number" min="1" max="100" class="form-control" required value="${defaultMaj}" /></div>
        </div>
        <div class="flex justify-end gap-2 mt-2">
          <button type="button" class="btn btn-secondary" onclick="EduGM.closeModal()">Cancel</button>
          <button type="submit" class="btn btn-primary">Create Election</button>
        </div>
      </form>
    `);
    document.getElementById('el-form').onsubmit = async (e) => {
      e.preventDefault();
      const sMs = Date.parse(document.getElementById('ef-start').value);
      const eMs = Date.parse(document.getElementById('ef-end').value);
      if (!sMs || !eMs || eMs <= sMs) { E.showToast('Deadline must be after start.', 'error'); return; }
      const ref = await E.ctx.db.collection('governance_elections').add({
        title: document.getElementById('ef-title').value.trim(),
        description: document.getElementById('ef-desc').value.trim(),
        created_by: E.ctx.user.uid,
        creator_name: E.ctx.profile.full_name || E.ctx.user.email,
        status: 'nominations',
        min_candidate_share_pct: Math.max(25, Number(document.getElementById('ef-min').value)),
        majority_threshold_pct: Number(document.getElementById('ef-maj').value),
        candidates: [],
        starts_at: firebase.firestore.Timestamp.fromMillis(sMs),
        ends_at: firebase.firestore.Timestamp.fromMillis(eMs),
        total_voted_share_pct: 0,
        role_applied: false,
        created_at: firebase.firestore.FieldValue.serverTimestamp(),
        updated_at: firebase.firestore.FieldValue.serverTimestamp()
      });
      await E.logAudit('ELECTION_CREATED', 'governance', ref.id, {});
      E.closeModal();
      E.showToast('Election created in Nominations phase.', 'success');
      await renderElections(content, directory, totalEligibleShare);
    };
  }

  async function nominateCandidate(elecId, cand, content, directory, totalEligibleShare) {
    const ref = E.ctx.db.collection('governance_elections').doc(elecId);
    const snap = await ref.get();
    const el = snap.data();
    const minReq = Math.max(25, Number(el.min_candidate_share_pct || 25));
    if (Number(cand.share_percentage || 0) < minReq) {
      E.showToast(`Candidate does not meet the ${minReq}% minimum shareholding requirement.`, 'error');
      return;
    }
    const existing = Array.isArray(el.candidates) ? [...el.candidates] : [];
    if (existing.some(c => c.uid === cand.uid)) { E.showToast('Already nominated.', 'error'); return; }
    existing.push({ uid: cand.uid, display_name: cand.display_name, share_percentage: cand.share_percentage, nominated_by: E.ctx.user.uid });
    await ref.update({ candidates: existing, updated_at: firebase.firestore.FieldValue.serverTimestamp() });
    await E.logAudit('CANDIDATE_NOMINATED', 'governance', cand.uid, { elecId });
    E.showToast(`${cand.display_name} nominated.`, 'success');
    await renderElections(content, directory, totalEligibleShare);
  }

  function openMemberNominateModal(elecId, eligibleMembers, content, directory, totalEligibleShare) {
    E.openModal('Nominate Eligible Member', `
      ${eligibleMembers.length
        ? `<div class="flex flex-col gap-2">${eligibleMembers.map(m => `
            <div class="card flex items-center justify-between" style="padding:0.75rem;">
              <div><strong>${E.escapeHtml(m.display_name)}</strong><div class="text-xs text-muted">${E.escapeHtml(m.role)} • ${E.formatPct(m.share_percentage)}</div></div>
              <button class="btn btn-primary btn-sm" data-pick-cand="${E.escapeHtml(m.uid)}" data-name="${E.escapeHtml(m.display_name)}" data-share="${Number(m.share_percentage || 0)}">Nominate</button>
            </div>`).join('')}</div>`
        : E.renderEmptyState('No eligible members', 'Candidates must hold at least 25% equity to qualify.')}
    `);
    document.querySelectorAll('[data-pick-cand]').forEach(btn => {
      btn.onclick = async () => {
        E.closeModal();
        await nominateCandidate(elecId, { uid: btn.dataset.pickCand, display_name: btn.dataset.name, share_percentage: Number(btn.dataset.share) }, content, directory, totalEligibleShare);
      };
    });
  }

  async function castElectionVote(elecId, candUid, candName, content, directory, totalEligibleShare) {
    const db = E.ctx.db;
    const uid = E.ctx.user.uid;
    const myShare = Number(E.ctx.profile.share_percentage || 0);
    E.confirmAction({
      title: `Confirm Election Ballot: ${candName}`,
      message: `Cast your immutable share-weighted ballot (${myShare.toFixed(2)}%) for ${candName}? Only one ballot per shareholder is permitted.`,
      confirmLabel: 'Cast Ballot',
      onConfirm: async () => {
        const ref = db.collection('governance_elections').doc(elecId);
        await ref.collection('votes').doc(uid).set({
          uid, candidate_uid: candUid, share_pct: myShare, voted_at: firebase.firestore.FieldValue.serverTimestamp()
        });
        const votesSnap = await ref.collection('votes').get();
        const el = (await ref.get()).data();
        const calc = E.computeElectionResult(
          el.candidates || [], votesSnap.docs.map(d => ({ uid: d.id, ...d.data() })),
          E.toTimestampMs(el.ends_at), el.majority_threshold_pct || 50, totalEligibleShare
        );
        const upd = { total_voted_share_pct: calc.totalVoted, updated_at: firebase.firestore.FieldValue.serverTimestamp() };
        if (calc.decided) {
          upd.status = calc.status;
          upd.winner_uid = calc.winner ? calc.winner.uid : null;
          upd.winner_name = calc.winner ? calc.winner.display_name : null;
          upd.winner_share_pct = calc.winner ? calc.winner.votes_share_pct : 0;
          upd.result_summary = calc.reason;
          upd.declared_at = firebase.firestore.FieldValue.serverTimestamp();
        }
        try {
          await ref.update(upd);
        } catch (err) {
          if (err && err.code !== 'permission-denied') throw err;
        }
        await E.logAudit('ELECTION_VOTE_CAST', 'governance', elecId, { candidate_uid: candUid, share_pct: myShare });
        E.showToast(calc.decided ? `Immutable ballot recorded! Projected outcome: ${calc.status.toUpperCase()} (finalized by server adjudication).` : 'Immutable ballot recorded.', 'success');
        await renderElections(content, directory, totalEligibleShare);
      }
    });
  }

  async function applyElectionWinner(elecId, content, directory, totalEligibleShare) {
    const db = E.ctx.db;
    const snap = await db.collection('governance_elections').doc(elecId).get();
    const el = snap.data();
    E.confirmAction({
      title: 'Apply Validated Owner Election Result',
      message: `Promote ${el.winner_name} to Owner role per valid election result?`,
      confirmLabel: 'Update Portal Role',
      onConfirm: async () => {
        const batch = db.batch();
        batch.update(db.collection('users').doc(el.winner_uid), { role: 'owner', governance_event_id: elecId, updated_at: firebase.firestore.FieldValue.serverTimestamp() });
        batch.update(db.collection('shareholders_public').doc(el.winner_uid), { role: 'owner', governance_event_id: elecId, updated_at: firebase.firestore.FieldValue.serverTimestamp() });
        batch.update(db.collection('governance_elections').doc(elecId), { role_applied: true, updated_at: firebase.firestore.FieldValue.serverTimestamp() });
        await batch.commit();
        await E.logAudit('OWNER_ELECTED', 'governance', el.winner_uid, { elecId });
        E.showToast(`${el.winner_name} is now Owner.`, 'success');
        await renderElections(content, await fetchShareholdersDirectory(), totalEligibleShare);
      }
    });
  }

  // =========================================================
  // 5. MY VOTING HISTORY
  // =========================================================
  async function renderVotingHistory(content) {
    const db = E.ctx.db;
    const uid = E.ctx.user.uid;
    const rows = [];

    const [pSnap, rSnap, eSnap] = await Promise.all([
      db.collection('proposals').get(),
      db.collection('removal_votes').get(),
      db.collection('governance_elections').get()
    ]);

    for (const d of pSnap.docs) {
      const v = await db.collection('proposals').doc(d.id).collection('votes').doc(uid).get();
      if (v.exists) rows.push({ type: 'Proposal', title: d.data().title, choice: v.data().choice.toUpperCase(), weight: v.data().share_pct, status: d.data().status, at: v.data().voted_at });
    }
    for (const d of rSnap.docs) {
      const v = await db.collection('removal_votes').doc(d.id).collection('votes').doc(uid).get();
      if (v.exists) rows.push({ type: `${d.data().target_type === 'owner' ? 'Owner' : 'Investor'} Removal`, title: d.data().target_name, choice: v.data().choice.toUpperCase(), weight: v.data().share_pct, status: d.data().status, at: v.data().voted_at });
    }
    for (const d of eSnap.docs) {
      const v = await db.collection('governance_elections').doc(d.id).collection('votes').doc(uid).get();
      if (v.exists) {
        const cand = (d.data().candidates || []).find(c => c.uid === v.data().candidate_uid);
        rows.push({ type: 'Owner Election', title: d.data().title, choice: cand ? cand.display_name : v.data().candidate_uid, weight: v.data().share_pct, status: d.data().status, at: v.data().voted_at });
      }
    }

    rows.sort((a, b) => E.toTimestampMs(b.at) - E.toTimestampMs(a.at));
    content.innerHTML = `
      <div class="table-wrap">
        <table>
          <thead><tr><th>Type</th><th>Item</th><th>My Ballot</th><th>Weight</th><th>Outcome</th><th>Date</th></tr></thead>
          <tbody>
            ${rows.map(r => `<tr><td><span class="badge badge-gray">${E.escapeHtml(r.type)}</span></td><td><strong>${E.escapeHtml(r.title)}</strong></td><td>${E.escapeHtml(r.choice)}</td><td>${E.formatPct(r.weight)}</td><td>${E.statusBadge(r.status)}</td><td class="text-xs text-muted">${E.formatDateTime(r.at)}</td></tr>`).join('')
              || `<tr><td colspan="6">${E.renderEmptyState('No ballots cast yet', 'Your immutable votes will appear here.')}</td></tr>`}
          </tbody>
        </table>
      </div>
    `;
  }

  E.governance = { renderGovernance, fetchShareholdersDirectory };
})(window);
