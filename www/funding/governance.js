/* EduGM Portal – Shareholder Voting & Protected Governance Module */
(function (root) {
  'use strict';

  const E = root.EduGM;
  let activeSubtab = 'proposals';

  function getMinGovernanceThresholds() {
    const settings = E.ctx.settings || {};
    return {
      proposalSupportMin: Math.max(30, Number(settings.proposal_support_min_pct ?? 30)),
      removalSupportMin: Math.max(30, Number(settings.removal_support_min_pct ?? 30)),
      majorityMin: Math.max(50, Number(settings.majority_threshold_pct ?? 50)),
      candidateMin: Math.max(25, Number(settings.owner_candidate_min_share_pct ?? 25))
    };
  }

  function resolveStartTimestampMs(rawValue) {
    const parsed = Date.parse(rawValue);
    if (!parsed || Number.isNaN(parsed)) return 0;
    const now = Date.now();
    // Guard against minor browser-vs-Firestore-server clock skew when organizer starts voting "now"
    if (parsed > now - 60000 && parsed <= now + 120000) {
      return now - 120000;
    }
    return parsed;
  }

  function isNumericShareValid(profile) {
    return !profile || profile.share_percentage == null || typeof profile.share_percentage === 'number';
  }

  async function refreshMyProfile() {
    const db = E.ctx.db;
    const user = E.ctx.user;
    if (!db || !user) return E.ctx.profile;
    try {
      const snap = await db.collection('users').doc(user.uid).get();
      if (snap.exists) {
        const fresh = { uid: user.uid, ...snap.data() };
        E.ctx.profile = fresh;
        const badgeShare = document.getElementById('user-badge-share');
        if (badgeShare && ['owner', 'board_member', 'investor'].includes(fresh.role)) {
          badgeShare.textContent = E.formatPct(fresh.share_percentage || 0);
        }
        const badgeRole = document.getElementById('user-badge-role');
        if (badgeRole) {
          badgeRole.textContent = String(fresh.role || 'applicant').replace('_', ' ').toUpperCase();
        }
      }
    } catch (err) {
      console.warn('Could not refresh live profile before governance action:', err);
    }
    return E.ctx.profile;
  }

  function ensureActiveVoterProfile(profile, requireCreate) {
    if (!profile) {
      throw new Error('Your portal profile is not loaded yet. Please sign out and sign in again.');
    }
    if (!['owner', 'board_member', 'investor'].includes(profile.role)) {
      throw new Error(`Your role (${profile.role || 'unknown'}) is not eligible for shareholder governance actions.`);
    }
    if (['suspended', 'removed'].includes(profile.account_status)) {
      throw new Error(`Your account status is "${profile.account_status}". Governance actions are disabled.`);
    }
    if (!isNumericShareValid(profile)) {
      throw new Error(`Your share_percentage in Firestore is stored as text ("${profile.share_percentage}") instead of a number. Update users/${profile.uid} so share_percentage is a numeric value.`);
    }
    if (profile.can_vote === false || profile.frozen_voting === true) {
      throw new Error('Voting permission is currently disabled for your account.');
    }
    if (requireCreate && profile.can_create_proposals === false) {
      throw new Error('Creating proposals or governance motions is currently disabled for your account.');
    }
    return Number(profile.share_percentage || 0);
  }

  async function fetchShareholdersDirectory() {
    try {
      const snap = await E.ctx.db.collection('shareholders_public').get();
      return snap.docs.map(d => ({ uid: d.id, ...d.data() }))
        .filter(m => ['owner', 'board_member', 'investor'].includes(m.role) && m.account_status !== 'removed');
    } catch (_) {
      return [];
    }
  }

  function getTotalActiveShare(directory, fallbackProfile) {
    const sum = (directory || []).reduce((acc, m) => acc + Math.max(0, Number(m.share_percentage || 0)), 0);
    if (sum > 0) return sum;
    const myShare = fallbackProfile ? Math.max(0, Number(fallbackProfile.share_percentage || 0)) : 0;
    return myShare > 0 ? myShare : 100;
  }

  async function safeGetCollectionDocs(queryOrRef) {
    try {
      const snap = await queryOrRef.get();
      return snap.docs || [];
    } catch (err) {
      console.warn('Governance read failed:', err);
      return [];
    }
  }

  function sortByCreatedDesc(items) {
    return items.sort((a, b) => E.toTimestampMs(b.created_at) - E.toTimestampMs(a.created_at));
  }

  function buildVoterContextTag(profile) {
    const role = (profile && profile.role) || 'unknown';
    const share = profile ? String(profile.share_percentage) : 'none';
    const status = (profile && profile.account_status) || 'active';
    return `role=${role}, status=${status}, share=${share}`;
  }

  async function renderGovernance(container, initialSubtab) {
    if (initialSubtab) activeSubtab = initialSubtab;
    await refreshMyProfile();
    await E.loadPortalSettings();
    const t = getMinGovernanceThresholds();

    container.innerHTML = `
      <div class="subtabs" role="tablist">
        <button class="subtab-btn ${activeSubtab === 'proposals' ? 'active' : ''}" data-gov-tab="proposals">Proposals (${t.proposalSupportMin}% Gate)</button>
        <button class="subtab-btn ${activeSubtab === 'owner_removal' ? 'active' : ''}" data-gov-tab="owner_removal">Owner Removal Vote</button>
        <button class="subtab-btn ${activeSubtab === 'investor_removal' ? 'active' : ''}" data-gov-tab="investor_removal">Investor Removal Vote</button>
        <button class="subtab-btn ${activeSubtab === 'elections' ? 'active' : ''}" data-gov-tab="elections">Owner Election (${t.candidateMin}% Min)</button>
        <button class="subtab-btn ${activeSubtab === 'history' ? 'active' : ''}" data-gov-tab="history">My Voting History</button>
      </div>
      ${!isNumericShareValid(E.ctx.profile) ? E.renderAlert(`Data format issue detected: your <code>share_percentage</code> in Firestore (<code>users/${E.escapeHtml(E.ctx.user.uid)}</code>) is saved as text instead of a <strong>number</strong>. Voting rules treat non-numeric shares as 0%.`, 'red') : ''}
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
    const totalEligibleShare = getTotalActiveShare(directory, E.ctx.profile);

    try {
      if (activeSubtab === 'proposals') await renderProposals(content, directory, totalEligibleShare);
      else if (activeSubtab === 'owner_removal') await renderRemovalVotes(content, 'owner', directory, totalEligibleShare);
      else if (activeSubtab === 'investor_removal') await renderRemovalVotes(content, 'investor', directory, totalEligibleShare);
      else if (activeSubtab === 'elections') await renderElections(content, directory, totalEligibleShare);
      else if (activeSubtab === 'history') await renderVotingHistory(content);
    } catch (err) {
      content.innerHTML = `<div class="alert alert-red">${E.escapeHtml(E.formatDbError(err, `render-${activeSubtab}`, buildVoterContextTag(E.ctx.profile)))}</div>`;
    }

    E.startCountdowns(content);
  }

  // =========================================================
  // 1. SHAREHOLDER PROPOSALS
  // =========================================================
  async function renderProposals(content, directory, totalEligibleShare) {
    const db = E.ctx.db;
    const user = E.ctx.user;
    const profile = E.ctx.profile;
    const t = getMinGovernanceThresholds();
    const canCreate = profile.can_create_proposals !== false && profile.can_vote !== false && profile.frozen_voting !== true;
    const isOwner = profile.role === 'owner';

    // Fetch without orderBy so manually-created Firestore docs missing created_at are still displayed.
    const rawDocs = await db.collection('proposals').get();
    const proposals = [];

    for (const doc of rawDocs.docs) {
      const p = { id: doc.id, ...doc.data() };
      const voteDocs = await safeGetCollectionDocs(db.collection('proposals').doc(doc.id).collection('votes'));
      let liveYes = 0, liveNo = 0, liveAbs = 0;
      p._myVote = null;
      voteDocs.forEach(vd => {
        const v = vd.data();
        const w = Number(v.share_pct || 0);
        if (v.choice === 'yes') liveYes += w;
        else if (v.choice === 'no') liveNo += w;
        else liveAbs += w;
        if (vd.id === user.uid) p._myVote = v;
      });
      p._voteCount = voteDocs.length;
      if (voteDocs.length > 0) {
        p.yes_share_pct = Number(liveYes.toFixed(4));
        p.no_share_pct = Number(liveNo.toFixed(4));
        p.abstain_share_pct = Number(liveAbs.toFixed(4));
      }
      p._liveRes = E.computeProposalResult(
        p.yes_share_pct, p.no_share_pct, p.abstain_share_pct,
        E.toTimestampMs(p.ends_at), p.majority_threshold_pct || t.majorityMin, totalEligibleShare
      );
      proposals.push(p);
    }
    sortByCreatedDesc(proposals);

    const cardsHtml = proposals.map(p => {
      const supportPct = Number(p.supporting_share_pct || 0);
      const reqSupport = Number(p.support_threshold_pct || t.proposalSupportMin);
      const supporterUids = Array.isArray(p.supporter_uids) ? p.supporter_uids : [];
      const invitedUids = Array.isArray(p.invited_uids) ? p.invited_uids : [];
      const alreadySupported = supporterUids.includes(user.uid);
      const isCreator = p.created_by === user.uid;
      const isInvited = invitedUids.includes(user.uid);
      const endMs = E.toTimestampMs(p.ends_at);
      const startMs = E.toTimestampMs(p.starts_at);
      const nowMs = Date.now();
      const votingWindowOpen = p.status === 'open' && (!startMs || nowMs >= startMs) && (!endMs || nowMs < endMs);
      const yes = Number(p.yes_share_pct || 0);
      const no = Number(p.no_share_pct || 0);
      const abs = Number(p.abstain_share_pct || 0);
      const scale = totalEligibleShare > 0 ? totalEligibleShare : 100;
      const liveDecided = p.status === 'open' && p._liveRes && p._liveRes.decided;
      const canOwnerDeclare = isOwner && p.status === 'open' && liveDecided;
      const canOwnerCancel = isOwner && ['gathering_support', 'open'].includes(p.status);

      return `
        <div class="card mb-2">
          <div class="flex items-center justify-between flex-wrap gap-2">
            <div class="flex items-center flex-wrap gap-1">
              <h4>${E.escapeHtml(p.title)}</h4>
              <span class="badge badge-gray">${E.escapeHtml(p.category || 'General')}</span>
              ${E.statusBadge(p.status)}
              ${liveDecided ? `<span class="badge badge-amber">Projected: ${E.escapeHtml(p._liveRes.status.toUpperCase())}</span>` : ''}
            </div>
            ${p.status === 'open' && endMs ? `<span class="countdown-pill" data-countdown-end="${endMs}">…</span>` : ''}
          </div>
          <p class="text-sm text-muted mt-1">${E.escapeHtml(p.description)}</p>
          <div class="text-xs text-muted mt-1">
            By <strong>${E.escapeHtml(p.creator_name || 'Shareholder')}</strong> • Majority Required: <strong>${E.escapeHtml(p.majority_threshold_pct || t.majorityMin)}%</strong> • Ballots: <strong>${p._voteCount}</strong>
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
                ${(isCreator || isOwner) ? `<button class="btn btn-soft btn-sm" data-invite-prop="${p.id}">Invite Shareholders</button>` : ''}
                ${canOwnerCancel ? `<button class="btn btn-secondary btn-sm" data-cancel-prop="${p.id}">Cancel Proposal</button>` : ''}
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
              ${p.result_summary ? `<div class="alert ${p.status === 'passed' ? 'alert-green' : 'alert-amber'} mt-2 text-sm">${E.escapeHtml(p.result_summary)}</div>` : (liveDecided ? `<div class="alert alert-blue mt-2 text-sm"><strong>Live Outcome Reached:</strong> ${E.escapeHtml(p._liveRes.reason)}</div>` : '')}
              <div class="flex items-center flex-wrap gap-2 mt-2">
                ${p._myVote ? `<span class="badge badge-blue">Immutable Ballot Cast: ${E.escapeHtml(String(p._myVote.choice).toUpperCase())} (${E.formatPct(p._myVote.share_pct)})</span>` :
                  votingWindowOpen && profile.can_vote !== false && profile.frozen_voting !== true ? `
                    <button class="btn btn-success btn-sm" data-vote-prop="${p.id}" data-choice="yes">Vote YES</button>
                    <button class="btn btn-danger btn-sm" data-vote-prop="${p.id}" data-choice="no">Vote NO</button>
                    <button class="btn btn-secondary btn-sm" data-vote-prop="${p.id}" data-choice="abstain">Abstain</button>
                  ` : `<span class="text-xs text-muted">${p.status === 'open' ? (startMs > nowMs ? `Voting opens ${E.formatDateTime(startMs)}.` : (endMs && nowMs >= endMs ? 'Deadline reached.' : 'Voting unavailable.')) : 'Voting closed.'}</span>`}
                ${(isCreator || isOwner) && p.status === 'open' ? `<button class="btn btn-soft btn-sm" data-invite-prop="${p.id}">Invite Shareholders</button>` : ''}
                ${canOwnerDeclare ? `<button class="btn btn-primary btn-sm" data-declare-prop="${p.id}">Declare Official Outcome (${E.escapeHtml(p._liveRes.status.toUpperCase())})</button>` : ''}
                ${canOwnerCancel ? `<button class="btn btn-secondary btn-sm" data-cancel-prop="${p.id}">Cancel Proposal</button>` : ''}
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
          <p class="text-sm text-muted">Proposals require at least <strong>${t.proposalSupportMin}%</strong> supporting share before voting opens. Ballots are share-weighted, live-tallied, and immutable.</p>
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
    content.querySelectorAll('[data-declare-prop]').forEach(btn => {
      const p = proposals.find(x => x.id === btn.dataset.declareProp);
      if (p) btn.onclick = () => declareProposalOutcome(p, content, directory, totalEligibleShare);
    });
    content.querySelectorAll('[data-cancel-prop]').forEach(btn => {
      const p = proposals.find(x => x.id === btn.dataset.cancelProp);
      if (p) btn.onclick = () => cancelProposal(p, content, directory, totalEligibleShare);
    });
  }

  function openCreateProposalModal(content, directory, totalEligibleShare) {
    const t = getMinGovernanceThresholds();
    const myShare = Number(E.ctx.profile.share_percentage || 0);
    const nowMs = Date.now();

    E.openModal('Create Shareholder Proposal', `
      <div class="alert alert-blue mb-2">
        Your current shareholding is <strong>${myShare.toFixed(2)}%</strong>.
        ${myShare + 0.0001 >= t.proposalSupportMin
          ? `Because this meets the ${t.proposalSupportMin}% requirement, voting opens immediately at the start date.`
          : `Because this is below ${t.proposalSupportMin}%, the proposal enters <strong>Gathering Support</strong> so you can invite other shareholders to co-sponsor it.`}
      </div>
      <div id="pf-error" class="alert alert-red hidden mb-2 text-sm"></div>
      <form id="prop-form" class="flex flex-col gap-2">
        <div class="form-group"><label>Proposal Title *</label><input id="pf-title" class="form-control" required maxlength="200" placeholder="e.g., Approve FY27 Scholarship Budget" /></div>
        <div class="form-group"><label>Category *</label>
          <select id="pf-cat" class="form-control">
            <option>General</option><option>Budget</option><option>Policy</option><option>Funding</option><option>Partnership</option><option>Governance</option>
          </select>
        </div>
        <div class="form-group"><label>Proposal Description &amp; Rationale *</label><textarea id="pf-desc" class="form-control" rows="4" required maxlength="10000"></textarea></div>
        <div class="form-grid">
          <div class="form-group"><label>Start Date &amp; Time *</label><input id="pf-start" type="datetime-local" class="form-control" required value="${E.toLocalInputValue(nowMs - 60000)}" /></div>
          <div class="form-group"><label>End Date &amp; Time *</label><input id="pf-end" type="datetime-local" class="form-control" required value="${E.toLocalInputValue(nowMs + 7 * 86400000)}" /></div>
          <div class="form-group"><label>Majority Threshold (min ${t.majorityMin}%)</label><input id="pf-maj" type="number" min="${t.majorityMin}" max="100" step="1" class="form-control" required value="${t.majorityMin}" /></div>
        </div>
        <div class="flex justify-end gap-2 mt-2">
          <button type="button" class="btn btn-secondary" onclick="EduGM.closeModal()">Cancel</button>
          <button id="pf-submit" type="submit" class="btn btn-primary">Publish Proposal</button>
        </div>
      </form>
    `);

    document.getElementById('prop-form').onsubmit = async (e) => {
      e.preventDefault();
      const errBox = document.getElementById('pf-error');
      const submitBtn = document.getElementById('pf-submit');
      errBox.classList.add('hidden');
      submitBtn.disabled = true;
      submitBtn.textContent = 'Publishing…';

      let step = 'validate-inputs';
      try {
        const startsMs = resolveStartTimestampMs(document.getElementById('pf-start').value);
        const endsMs = Date.parse(document.getElementById('pf-end').value);
        const maj = Number(document.getElementById('pf-maj').value);
        if (!startsMs || !endsMs || endsMs <= startsMs) {
          throw new Error('End date/time must be after the start date/time.');
        }
        if (Number.isNaN(maj) || maj < t.majorityMin || maj > 100) {
          throw new Error(`Majority threshold must be between ${t.majorityMin}% and 100%.`);
        }

        step = 'refresh-profile';
        const profile = await refreshMyProfile();
        const liveShare = ensureActiveVoterProfile(profile, true);
        const uid = E.ctx.user.uid;
        const displayName = String(profile.full_name || profile.display_name || E.ctx.user.email || 'Shareholder').slice(0, 120);
        const status = liveShare + 0.0001 >= t.proposalSupportMin ? 'open' : 'gathering_support';

        step = 'create-proposal-batch';
        const db = E.ctx.db;
        const ref = db.collection('proposals').doc();
        const nowTs = firebase.firestore.FieldValue.serverTimestamp();
        const batch = db.batch();
        batch.set(ref, {
          title: document.getElementById('pf-title').value.trim().slice(0, 200),
          category: document.getElementById('pf-cat').value,
          description: document.getElementById('pf-desc').value.trim().slice(0, 10000),
          created_by: uid,
          creator_name: displayName,
          creator_share_pct: liveShare,
          supporting_share_pct: liveShare,
          supporter_uids: [uid],
          invited_uids: [],
          accepted_uids: [uid],
          support_threshold_pct: t.proposalSupportMin,
          majority_threshold_pct: maj,
          starts_at: firebase.firestore.Timestamp.fromMillis(startsMs),
          ends_at: firebase.firestore.Timestamp.fromMillis(endsMs),
          status,
          yes_share_pct: 0,
          no_share_pct: 0,
          abstain_share_pct: 0,
          total_voted_share_pct: 0,
          created_at: nowTs,
          updated_at: nowTs
        });
        batch.set(ref.collection('supports').doc(uid), {
          uid,
          display_name: displayName,
          share_pct: liveShare,
          accepted_at: nowTs
        });
        await batch.commit();

        await E.logAudit('PROPOSAL_CREATED', 'governance', ref.id, { status, share_pct: liveShare });
        E.closeModal();
        E.showToast(status === 'open' ? 'Proposal created and opened for voting.' : 'Proposal created in Gathering Support phase.', 'success');
        await renderProposals(content, directory, totalEligibleShare);
      } catch (err) {
        errBox.textContent = E.formatDbError(err, step, buildVoterContextTag(E.ctx.profile));
        errBox.classList.remove('hidden');
        submitBtn.disabled = false;
        submitBtn.textContent = 'Publish Proposal';
      }
    };
  }

  async function supportProposal(propId, content, directory, totalEligibleShare) {
    const profile = await refreshMyProfile();
    let liveShare = 0;
    try {
      liveShare = ensureActiveVoterProfile(profile, false);
    } catch (err) {
      E.showToast(err.message, 'error');
      return;
    }
    const uid = E.ctx.user.uid;
    E.confirmAction({
      title: 'Co-Sponsor / Support Proposal',
      message: `Add your ${liveShare.toFixed(2)}% shareholding weight to support this proposal? Once total support meets the threshold, voting opens automatically.`,
      confirmLabel: 'Confirm Support',
      onConfirm: async () => {
        try {
          const freshProfile = await refreshMyProfile();
          const myShare = ensureActiveVoterProfile(freshProfile, false);
          const db = E.ctx.db;
          const ref = db.collection('proposals').doc(propId);
          const snap = await ref.get();
          if (!snap.exists) throw new Error('Proposal not found.');
          const p = snap.data();
          if (p.status !== 'gathering_support') throw new Error(`Proposal is no longer gathering support (status: ${p.status}).`);
          const supporters = Array.isArray(p.supporter_uids) ? [...p.supporter_uids] : [];
          if (supporters.includes(uid)) throw new Error('You have already supported this proposal.');
          supporters.push(uid);
          const accepted = Array.isArray(p.accepted_uids) ? [...new Set([...p.accepted_uids, uid])] : [uid];
          const newSupport = Number((Number(p.supporting_share_pct || 0) + myShare).toFixed(4));
          const reqThreshold = Number(p.support_threshold_pct || 30);
          const nextStatus = newSupport + 0.0001 >= reqThreshold ? 'open' : 'gathering_support';
          const nowTs = firebase.firestore.FieldValue.serverTimestamp();

          const batch = db.batch();
          batch.set(ref.collection('supports').doc(uid), {
            uid,
            display_name: String(freshProfile.full_name || freshProfile.display_name || E.ctx.user.email || 'Shareholder').slice(0, 120),
            share_pct: myShare,
            accepted_at: nowTs
          });
          batch.update(ref, {
            supporter_uids: supporters,
            accepted_uids: accepted,
            supporting_share_pct: newSupport,
            status: nextStatus,
            updated_at: nowTs
          });
          await batch.commit();
          await E.logAudit('PROPOSAL_SUPPORTED', 'governance', propId, { newSupport, nextStatus });
          E.showToast(nextStatus === 'open' ? 'Threshold reached! Voting is now open.' : 'Support recorded.', 'success');
          await renderProposals(content, directory, totalEligibleShare);
        } catch (err) {
          throw new Error(E.formatDbError(err, 'support-proposal', buildVoterContextTag(E.ctx.profile)));
        }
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
      <div id="inv-sh-err" class="alert alert-red hidden mb-2 text-sm"></div>
      <div class="check-list" id="inv-sh-list">${rows || '<p class="text-sm text-muted">No other active shareholders found.</p>'}</div>
      <div class="flex justify-end gap-2 mt-3">
        <button type="button" class="btn btn-secondary" onclick="EduGM.closeModal()">Cancel</button>
        <button type="button" id="inv-sh-save" class="btn btn-primary">Send Invitations</button>
      </div>
    `);

    document.getElementById('inv-sh-save').onclick = async () => {
      const errBox = document.getElementById('inv-sh-err');
      errBox.classList.add('hidden');
      const picked = [...document.querySelectorAll('#inv-sh-list input:checked')].map(i => i.value);
      if (!picked.length) { E.showToast('Select at least one shareholder.', 'error'); return; }
      const saveBtn = document.getElementById('inv-sh-save');
      saveBtn.disabled = true;
      try {
        const ref = E.ctx.db.collection(collectionName).doc(docId);
        const snap = await ref.get();
        if (!snap.exists) throw new Error('Governance record not found.');
        const existing = Array.isArray(snap.data().invited_uids) ? snap.data().invited_uids : [];
        const merged = [...new Set([...existing, ...picked])];
        await ref.update({ invited_uids: merged, updated_at: firebase.firestore.FieldValue.serverTimestamp() });
        await E.logAudit('SHAREHOLDERS_INVITED_TO_VOTE', 'governance', docId, { collectionName, count: picked.length });
        E.closeModal();
        E.showToast(`Invited ${picked.length} shareholder(s).`, 'success');
        if (onDone) await onDone();
      } catch (err) {
        errBox.textContent = E.formatDbError(err, 'invite-shareholders', buildVoterContextTag(E.ctx.profile));
        errBox.classList.remove('hidden');
        saveBtn.disabled = false;
      }
    };
  }

  async function castProposalVote(propId, choice, content, directory, totalEligibleShare) {
    const profile = await refreshMyProfile();
    let previewShare = 0;
    try {
      previewShare = ensureActiveVoterProfile(profile, false);
    } catch (err) {
      E.showToast(err.message, 'error');
      return;
    }
    const uid = E.ctx.user.uid;
    E.confirmAction({
      title: `Confirm Immutable Ballot: ${choice.toUpperCase()}`,
      message: `You are casting a permanent, share-weighted ballot (${previewShare.toFixed(2)}% share). You cannot change or delete your vote after submission.`,
      confirmLabel: `Cast ${choice.toUpperCase()} Ballot`,
      danger: choice === 'no',
      onConfirm: async () => {
        try {
          const freshProfile = await refreshMyProfile();
          const myShare = ensureActiveVoterProfile(freshProfile, false);
          const ref = E.ctx.db.collection('proposals').doc(propId);
          const pSnap = await ref.get();
          if (!pSnap.exists) throw new Error('Proposal not found.');
          const pData = pSnap.data();
          if (pData.status !== 'open') throw new Error(`Voting is closed (status: ${pData.status}).`);
          const startMs = E.toTimestampMs(pData.starts_at);
          const endMs = E.toTimestampMs(pData.ends_at);
          if (startMs && Date.now() < startMs) throw new Error(`Voting window starts at ${E.formatDateTime(startMs)}.`);
          if (endMs && Date.now() >= endMs) throw new Error(`Voting deadline passed at ${E.formatDateTime(endMs)}.`);

          await ref.collection('votes').doc(uid).set({
            uid,
            choice,
            share_pct: myShare,
            voter_name: String(freshProfile.full_name || freshProfile.display_name || E.ctx.user.email || 'Shareholder').slice(0, 120),
            voted_at: firebase.firestore.FieldValue.serverTimestamp()
          });
          await E.logAudit('PROPOSAL_VOTE_CAST', 'governance', propId, { choice, share_pct: myShare });
          E.showToast('Immutable ballot recorded! Live tallies updated.', 'success');
          await renderProposals(content, directory, totalEligibleShare);
        } catch (err) {
          throw new Error(E.formatDbError(err, 'cast-proposal-vote', buildVoterContextTag(E.ctx.profile)));
        }
      }
    });
  }

  function declareProposalOutcome(p, content, directory, totalEligibleShare) {
    const res = p._liveRes;
    if (!res || !res.decided) {
      E.showToast('Voting has not reached a decided outcome yet.', 'error');
      return;
    }
    E.confirmAction({
      title: `Declare Official Outcome: ${res.status.toUpperCase()}`,
      message: `${res.reason} Save this outcome permanently on the proposal record? (All individual ballots remain immutable.)`,
      confirmLabel: 'Declare Outcome',
      danger: res.status === 'rejected',
      onConfirm: async () => {
        try {
          const yes = Number(p.yes_share_pct || 0);
          const no = Number(p.no_share_pct || 0);
          const abs = Number(p.abstain_share_pct || 0);
          const total = Number((yes + no + abs).toFixed(4));
          const nowTs = firebase.firestore.FieldValue.serverTimestamp();
          await E.ctx.db.collection('proposals').doc(p.id).update({
            status: res.status,
            yes_share_pct: yes,
            no_share_pct: no,
            abstain_share_pct: abs,
            total_voted_share_pct: total,
            result_summary: String(res.reason || '').slice(0, 2000),
            declared_at: nowTs,
            updated_at: nowTs
          });
          await E.logAudit('PROPOSAL_RESULT_DECLARED', 'governance', p.id, { status: res.status, yes, no, abs });
          E.showToast(`Proposal outcome declared: ${res.status.toUpperCase()}.`, 'success');
          await renderProposals(content, directory, totalEligibleShare);
        } catch (err) {
          throw new Error(E.formatDbError(err, 'declare-proposal-outcome', buildVoterContextTag(E.ctx.profile)));
        }
      }
    });
  }

  function cancelProposal(p, content, directory, totalEligibleShare) {
    E.openModal(`Cancel Proposal: ${p.title}`, `
      <form id="cp-form" class="flex flex-col gap-2">
        <p class="text-sm text-muted">Cancel this proposal before an outcome is declared. The record and any cast ballots remain permanently archived.</p>
        <div id="cp-err" class="alert alert-red hidden text-sm"></div>
        <div class="form-group"><label>Reason for Cancellation *</label><textarea id="cp-reason" class="form-control" rows="3" required minlength="5" maxlength="1000"></textarea></div>
        <div class="flex justify-end gap-2 mt-2">
          <button type="button" class="btn btn-secondary" onclick="EduGM.closeModal()">Back</button>
          <button id="cp-submit" type="submit" class="btn btn-danger">Confirm Cancellation</button>
        </div>
      </form>
    `, 'narrow');
    document.getElementById('cp-form').onsubmit = async (e) => {
      e.preventDefault();
      const errBox = document.getElementById('cp-err');
      const btn = document.getElementById('cp-submit');
      errBox.classList.add('hidden');
      btn.disabled = true;
      try {
        const reason = document.getElementById('cp-reason').value.trim();
        await E.ctx.db.collection('proposals').doc(p.id).update({
          status: 'cancelled',
          result_summary: `Cancelled by Owner: ${reason}`.slice(0, 2000),
          updated_at: firebase.firestore.FieldValue.serverTimestamp()
        });
        await E.logAudit('PROPOSAL_CANCELLED', 'governance', p.id, { reason });
        E.closeModal();
        E.showToast('Proposal cancelled.', 'success');
        await renderProposals(content, directory, totalEligibleShare);
      } catch (err) {
        errBox.textContent = E.formatDbError(err, 'cancel-proposal', buildVoterContextTag(E.ctx.profile));
        errBox.classList.remove('hidden');
        btn.disabled = false;
      }
    };
  }

  // =========================================================
  // 2 & 3. PROTECTED REMOVAL VOTES (OWNER & INVESTOR)
  // =========================================================
  async function renderRemovalVotes(content, targetType, directory, totalEligibleShare) {
    const db = E.ctx.db;
    const user = E.ctx.user;
    const profile = E.ctx.profile;
    const isOwnerTarget = targetType === 'owner';
    const t = getMinGovernanceThresholds();

    const allDocs = await db.collection('removal_votes').get();
    const filteredDocs = allDocs.docs.filter(d => d.data().target_type === targetType);

    const items = [];
    for (const doc of filteredDocs) {
      const r = { id: doc.id, ...doc.data() };
      const voteDocs = await safeGetCollectionDocs(db.collection('removal_votes').doc(doc.id).collection('votes'));
      let liveYes = 0, liveNo = 0, liveAbs = 0;
      r._myVote = null;
      voteDocs.forEach(vd => {
        const v = vd.data();
        const w = Number(v.share_pct || 0);
        if (v.choice === 'yes') liveYes += w;
        else if (v.choice === 'no') liveNo += w;
        else liveAbs += w;
        if (vd.id === user.uid) r._myVote = v;
      });
      r._voteCount = voteDocs.length;
      if (voteDocs.length > 0) {
        r.yes_share_pct = Number(liveYes.toFixed(4));
        r.no_share_pct = Number(liveNo.toFixed(4));
        r.abstain_share_pct = Number(liveAbs.toFixed(4));
      }
      r._liveRes = E.computeProposalResult(
        r.yes_share_pct, r.no_share_pct, r.abstain_share_pct,
        E.toTimestampMs(r.ends_at), r.majority_threshold_pct || t.majorityMin, totalEligibleShare
      );
      items.push(r);
    }
    sortByCreatedDesc(items);

    const cardsHtml = items.map(r => {
      const startMs = E.toTimestampMs(r.starts_at);
      const endMs = E.toTimestampMs(r.ends_at);
      const nowMs = Date.now();
      const votingWindowOpen = r.status === 'open' && (!startMs || nowMs >= startMs) && (!endMs || nowMs < endMs);
      const supportPct = Number(r.supporting_share_pct || 0);
      const reqSupport = Number(r.support_threshold_pct || t.removalSupportMin);
      const supporters = Array.isArray(r.supporter_uids) ? r.supporter_uids : [];
      const alreadySupported = supporters.includes(user.uid);
      const isCreator = r.created_by === user.uid;
      const proofUrl = E.safeUrl(r.proof_url);
      const yes = Number(r.yes_share_pct || 0);
      const no = Number(r.no_share_pct || 0);
      const abs = Number(r.abstain_share_pct || 0);
      const scale = totalEligibleShare > 0 ? totalEligibleShare : 100;
      const liveDecided = r.status === 'open' && r._liveRes && r._liveRes.decided;

      return `
        <div class="card mb-2" style="border-left:4px solid ${r.status === 'passed' ? '#10B981' : '#DC2626'};">
          <div class="flex items-center justify-between flex-wrap gap-2">
            <div class="flex items-center flex-wrap gap-1">
              <h4>Remove ${isOwnerTarget ? 'Owner' : 'Investor'}: ${E.escapeHtml(r.target_name || 'Member')}</h4>
              <span class="badge badge-dark">${E.escapeHtml(r.allegation_category)}</span>
              ${E.statusBadge(r.status)}
              ${liveDecided ? `<span class="badge badge-amber">Projected: ${E.escapeHtml(r._liveRes.status.toUpperCase())}</span>` : ''}
            </div>
            ${r.status === 'open' && endMs ? `<span class="countdown-pill" data-countdown-end="${endMs}">…</span>` : ''}
          </div>
          <div class="text-xs text-muted mt-1">
            Filed by <strong>${E.escapeHtml(r.creator_name || 'Shareholder')}</strong> • Majority Required: <strong>${E.escapeHtml(r.majority_threshold_pct || t.majorityMin)}%</strong> • Ballots: <strong>${r._voteCount}</strong>
            ${startMs ? ` • Starts: ${E.formatDateTime(startMs)}` : ''}
            ${endMs ? ` • Ends: ${E.formatDateTime(endMs)}` : ''}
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
              <div class="flex items-center flex-wrap gap-2 mt-2">
                ${!alreadySupported ? `<button class="btn btn-primary btn-sm" data-support-rem="${r.id}">Co-Sponsor Filing (+${E.formatPct(profile.share_percentage)})</button>` : `<span class="badge badge-green">Co-Sponsored</span>`}
                ${(isCreator || profile.role === 'owner') ? `<button class="btn btn-soft btn-sm" data-invite-rem="${r.id}">Invite Shareholders</button>` : ''}
              </div>
            </div>
          ` : `
            <div class="mt-2">
              <div class="flex items-center justify-between text-xs mb-1">
                <span class="text-success font-semibold">YES (Remove): ${yes.toFixed(2)}%</span>
                <span class="text-danger font-semibold">NO (Keep): ${no.toFixed(2)}%</span>
                <span class="text-muted">ABSTAIN: ${abs.toFixed(2)}% • Target Share: ${E.formatPct(r.target_share_pct)}</span>
              </div>
              <div class="progress-track" style="display:flex;">
                <div class="progress-fill green" style="width:${Math.min(100, (yes / scale) * 100)}%; border-radius:0;"></div>
                <div class="progress-fill red" style="width:${Math.min(100, (no / scale) * 100)}%; border-radius:0;"></div>
              </div>
              ${r.result_summary ? `<div class="alert alert-blue mt-2 text-sm">${E.escapeHtml(r.result_summary)}</div>` : (liveDecided ? `<div class="alert alert-amber mt-2 text-sm"><strong>Protected Adjudication Required:</strong> ${E.escapeHtml(r._liveRes.reason)} For anti-tampering protection, removal vote finalization and role changes are executed only by trusted server-side Admin SDK / Cloud Functions after auditing the immutable ballots.</div>` : '')}
              <div class="flex items-center flex-wrap gap-2 mt-2">
                ${r._myVote ? `<span class="badge badge-blue">Immutable Ballot Cast: ${E.escapeHtml(String(r._myVote.choice).toUpperCase())} (${E.formatPct(r._myVote.share_pct)})</span>` :
                  votingWindowOpen && profile.can_vote !== false && profile.frozen_voting !== true ? `
                    <button class="btn btn-danger btn-sm" data-vote-rem="${r.id}" data-choice="yes">Vote YES (Remove)</button>
                    <button class="btn btn-secondary btn-sm" data-vote-rem="${r.id}" data-choice="no">Vote NO (Retain)</button>
                    <button class="btn btn-secondary btn-sm" data-vote-rem="${r.id}" data-choice="abstain">Abstain</button>
                  ` : `<span class="text-xs text-muted">${r.status === 'open' ? (startMs > nowMs ? `Voting opens ${E.formatDateTime(startMs)}.` : 'Voting window closed.') : 'Voting closed.'}</span>`}
                ${r.role_applied ? `<span class="badge badge-green">Role Change Applied (Records &amp; Equity Preserved)</span>` : ''}
                ${r.status === 'passed' && !r.role_applied ? `<span class="badge badge-amber">Awaiting Server Adjudication for Role Change</span>` : ''}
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
  }

  function openFileRemovalModal(content, targetType, directory, totalEligibleShare) {
    const isOwnerTarget = targetType === 'owner';
    const candidates = directory.filter(m => isOwnerTarget ? m.role === 'owner' : ['investor', 'board_member'].includes(m.role));
    if (!candidates.length) {
      E.showToast(`No eligible ${isOwnerTarget ? 'Owner' : 'invested shareholder'} found to target.`, 'error');
      return;
    }
    const t = getMinGovernanceThresholds();
    const myShare = Number(E.ctx.profile.share_percentage || 0);
    const nowMs = Date.now();

    E.openModal(`File ${isOwnerTarget ? 'Owner' : 'Investor'} Removal Motion`, `
      <div class="alert alert-amber mb-2">
        Mandatory evidence rule: filings without a formal allegation (min 20 chars) and documentary proof (min 10 chars) are blocked by both application logic and Firestore Security Rules.
      </div>
      <div id="rf-error" class="alert alert-red hidden mb-2 text-sm"></div>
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
          <textarea id="rf-text" class="form-control" rows="4" required minlength="20" maxlength="5000" placeholder="State the specific factual allegation, dates, and violated agreement clauses…"></textarea>
        </div>
        <div class="form-group">
          <label>Proof Description (min 10 characters) *</label>
          <textarea id="rf-proof-desc" class="form-control" rows="2" required minlength="10" maxlength="3000" placeholder="Describe the attached proof document or verifiable evidence…"></textarea>
        </div>
        <div class="form-grid">
          <div class="form-group"><label>Upload Proof Document (PDF/Image)</label><input id="rf-proof-file" type="file" class="form-control" accept=".pdf,.png,.jpg,.jpeg,.webp" /></div>
          <div class="form-group"><label>Or External Proof URL (https://)</label><input id="rf-proof-url" type="url" class="form-control" placeholder="https://..." /></div>
        </div>
        <div class="form-grid">
          <div class="form-group"><label>Start Date/Time *</label><input id="rf-start" type="datetime-local" class="form-control" required value="${E.toLocalInputValue(nowMs - 60000)}" /></div>
          <div class="form-group"><label>End Date/Time *</label><input id="rf-end" type="datetime-local" class="form-control" required value="${E.toLocalInputValue(nowMs + 7 * 86400000)}" /></div>
          <div class="form-group"><label>Majority Threshold (min ${t.majorityMin}%)</label><input id="rf-maj" type="number" min="${t.majorityMin}" max="100" class="form-control" required value="${t.majorityMin}" /></div>
        </div>
        <div class="flex justify-end gap-2 mt-2">
          <button type="button" class="btn btn-secondary" onclick="EduGM.closeModal()">Cancel</button>
          <button id="rf-submit" type="submit" class="btn btn-danger">Submit Protected Removal Motion</button>
        </div>
      </form>
    `, 'wide');

    document.getElementById('rem-form').onsubmit = async (e) => {
      e.preventDefault();
      const errBox = document.getElementById('rf-error');
      errBox.classList.add('hidden');
      const btn = document.getElementById('rf-submit');
      btn.disabled = true;
      btn.textContent = 'Submitting…';
      let step = 'validate-inputs';

      try {
        const sel = document.getElementById('rf-target');
        const targetUid = sel.value;
        const opt = sel.options[sel.selectedIndex];
        const cat = document.getElementById('rf-cat').value;
        const text = document.getElementById('rf-text').value.trim();
        const proofDesc = document.getElementById('rf-proof-desc').value.trim();
        let proofUrl = document.getElementById('rf-proof-url').value.trim();

        const check = E.validateRemovalFiling(targetType, cat, text, proofDesc, proofUrl);
        if (!check.ok) throw new Error(check.error);
        if (proofUrl && !/^https:\/\//i.test(proofUrl)) {
          throw new Error('External Proof URL must start with https:// (required by Firestore security rules).');
        }

        const startsMs = resolveStartTimestampMs(document.getElementById('rf-start').value);
        const endsMs = Date.parse(document.getElementById('rf-end').value);
        const maj = Number(document.getElementById('rf-maj').value);
        if (!startsMs || !endsMs || endsMs <= startsMs) throw new Error('End date must be after start date.');
        if (Number.isNaN(maj) || maj < t.majorityMin || maj > 100) {
          throw new Error(`Majority threshold must be between ${t.majorityMin}% and 100%.`);
        }

        step = 'refresh-profile';
        const profile = await refreshMyProfile();
        const liveShare = ensureActiveVoterProfile(profile, true);
        let targetSharePct = Number(opt.dataset.share || 0);

        // If Owner is filing, read live users/{targetUid} to guarantee exact match with rules
        if (profile.role === 'owner') {
          step = 'read-target-share';
          const tSnap = await E.ctx.db.collection('users').doc(targetUid).get();
          if (tSnap.exists && typeof tSnap.data().share_percentage === 'number') {
            targetSharePct = tSnap.data().share_percentage;
          }
        }

        const file = document.getElementById('rf-proof-file').files[0];
        let proofFileName = '';
        if (file) {
          step = 'upload-proof-file';
          const uploaded = await E.uploadFile(`governance_proofs/${targetType}_${Date.now()}`, file);
          proofUrl = uploaded.url;
          proofFileName = uploaded.name;
        }

        step = 'create-removal-batch';
        const uid = E.ctx.user.uid;
        const displayName = String(profile.full_name || profile.display_name || E.ctx.user.email || 'Shareholder').slice(0, 120);
        const status = liveShare + 0.0001 >= t.removalSupportMin ? 'open' : 'gathering_support';
        const db = E.ctx.db;
        const ref = db.collection('removal_votes').doc();
        const nowTs = firebase.firestore.FieldValue.serverTimestamp();
        const batch = db.batch();
        batch.set(ref, {
          target_type: targetType,
          target_uid: targetUid,
          target_name: String(opt.dataset.name || 'Member').slice(0, 120),
          target_share_pct: targetSharePct,
          allegation_category: cat,
          allegation_text: text,
          proof_description: proofDesc,
          proof_url: proofUrl || '',
          proof_file_name: proofFileName.slice(0, 255),
          created_by: uid,
          creator_name: displayName,
          supporting_share_pct: liveShare,
          supporter_uids: [uid],
          invited_uids: [],
          accepted_uids: [uid],
          support_threshold_pct: t.removalSupportMin,
          majority_threshold_pct: maj,
          starts_at: firebase.firestore.Timestamp.fromMillis(startsMs),
          ends_at: firebase.firestore.Timestamp.fromMillis(endsMs),
          status,
          yes_share_pct: 0,
          no_share_pct: 0,
          abstain_share_pct: 0,
          total_voted_share_pct: 0,
          role_applied: false,
          created_at: nowTs,
          updated_at: nowTs
        });
        batch.set(ref.collection('supports').doc(uid), {
          uid,
          display_name: displayName,
          share_pct: liveShare,
          accepted_at: nowTs
        });
        await batch.commit();

        await E.logAudit(`${targetType.toUpperCase()}_REMOVAL_MOTION_FILED`, 'governance', targetUid, { vote_id: ref.id, allegation_category: cat });
        E.closeModal();
        E.showToast('Removal motion filed with documented allegation and proof.', 'success');
        await renderRemovalVotes(content, targetType, directory, totalEligibleShare);
      } catch (err) {
        errBox.textContent = E.formatDbError(err, step, buildVoterContextTag(E.ctx.profile));
        errBox.classList.remove('hidden');
        btn.disabled = false;
        btn.textContent = 'Submit Protected Removal Motion';
      }
    };
  }

  async function supportRemovalVote(voteId, content, targetType, directory, totalEligibleShare) {
    const profile = await refreshMyProfile();
    let previewShare = 0;
    try {
      previewShare = ensureActiveVoterProfile(profile, false);
    } catch (err) {
      E.showToast(err.message, 'error');
      return;
    }
    const uid = E.ctx.user.uid;
    E.confirmAction({
      title: 'Co-Sponsor Removal Motion',
      message: `Add your ${previewShare.toFixed(2)}% share weight to support opening this removal vote?`,
      confirmLabel: 'Co-Sponsor',
      onConfirm: async () => {
        try {
          const freshProfile = await refreshMyProfile();
          const myShare = ensureActiveVoterProfile(freshProfile, false);
          const db = E.ctx.db;
          const ref = db.collection('removal_votes').doc(voteId);
          const snap = await ref.get();
          if (!snap.exists) throw new Error('Removal motion not found.');
          const r = snap.data();
          if (r.status !== 'gathering_support') throw new Error(`Removal vote is no longer gathering support (status: ${r.status}).`);
          const supporters = Array.isArray(r.supporter_uids) ? [...r.supporter_uids] : [];
          if (supporters.includes(uid)) throw new Error('You have already co-sponsored this motion.');
          supporters.push(uid);
          const accepted = Array.isArray(r.accepted_uids) ? [...new Set([...r.accepted_uids, uid])] : [uid];
          const newSupport = Number((Number(r.supporting_share_pct || 0) + myShare).toFixed(4));
          const reqThreshold = Number(r.support_threshold_pct || 30);
          const nextStatus = newSupport + 0.0001 >= reqThreshold ? 'open' : 'gathering_support';
          const nowTs = firebase.firestore.FieldValue.serverTimestamp();

          const batch = db.batch();
          batch.set(ref.collection('supports').doc(uid), {
            uid,
            display_name: String(freshProfile.full_name || freshProfile.display_name || E.ctx.user.email || 'Shareholder').slice(0, 120),
            share_pct: myShare,
            accepted_at: nowTs
          });
          batch.update(ref, {
            supporter_uids: supporters,
            accepted_uids: accepted,
            supporting_share_pct: newSupport,
            status: nextStatus,
            updated_at: nowTs
          });
          await batch.commit();
          await E.logAudit('REMOVAL_MOTION_SUPPORTED', 'governance', voteId, { newSupport, nextStatus });
          E.showToast(nextStatus === 'open' ? 'Threshold reached! Removal vote is now open.' : 'Support recorded.', 'success');
          await renderRemovalVotes(content, targetType, directory, totalEligibleShare);
        } catch (err) {
          throw new Error(E.formatDbError(err, 'support-removal-vote', buildVoterContextTag(E.ctx.profile)));
        }
      }
    });
  }

  async function castRemovalVote(voteId, choice, content, targetType, directory, totalEligibleShare) {
    const profile = await refreshMyProfile();
    let previewShare = 0;
    try {
      previewShare = ensureActiveVoterProfile(profile, false);
    } catch (err) {
      E.showToast(err.message, 'error');
      return;
    }
    const uid = E.ctx.user.uid;
    E.confirmAction({
      title: `Confirm Removal Ballot: ${choice.toUpperCase()}`,
      message: `Your immutable ballot carries ${previewShare.toFixed(2)}% shareholding weight.`,
      confirmLabel: `Cast ${choice.toUpperCase()} Ballot`,
      danger: choice === 'yes',
      onConfirm: async () => {
        try {
          const freshProfile = await refreshMyProfile();
          const myShare = ensureActiveVoterProfile(freshProfile, false);
          const ref = E.ctx.db.collection('removal_votes').doc(voteId);
          const rSnap = await ref.get();
          if (!rSnap.exists) throw new Error('Removal vote not found.');
          const rData = rSnap.data();
          if (rData.status !== 'open') throw new Error(`Removal vote is not open (status: ${rData.status}).`);
          const startMs = E.toTimestampMs(rData.starts_at);
          const endMs = E.toTimestampMs(rData.ends_at);
          if (startMs && Date.now() < startMs) throw new Error(`Voting window starts at ${E.formatDateTime(startMs)}.`);
          if (endMs && Date.now() >= endMs) throw new Error(`Voting deadline passed at ${E.formatDateTime(endMs)}.`);

          await ref.collection('votes').doc(uid).set({
            uid,
            choice,
            share_pct: myShare,
            voter_name: String(freshProfile.full_name || freshProfile.display_name || E.ctx.user.email || 'Shareholder').slice(0, 120),
            voted_at: firebase.firestore.FieldValue.serverTimestamp()
          });
          await E.logAudit('REMOVAL_VOTE_CAST', 'governance', voteId, { choice, share_pct: myShare });
          E.showToast('Immutable removal ballot recorded! Live tallies updated.', 'success');
          await renderRemovalVotes(content, targetType, directory, totalEligibleShare);
        } catch (err) {
          throw new Error(E.formatDbError(err, 'cast-removal-vote', buildVoterContextTag(E.ctx.profile)));
        }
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
    const t = getMinGovernanceThresholds();
    const isOwner = profile.role === 'owner';

    const rawDocs = await db.collection('governance_elections').get();
    const elections = [];
    for (const doc of rawDocs.docs) {
      const el = { id: doc.id, ...doc.data() };
      const voteDocs = await safeGetCollectionDocs(db.collection('governance_elections').doc(doc.id).collection('votes'));
      el._votes = voteDocs.map(v => ({ uid: v.id, ...v.data() }));
      el._myVote = el._votes.find(v => v.uid === user.uid) || null;
      el._calc = E.computeElectionResult(
        el.candidates || [], el._votes, E.toTimestampMs(el.ends_at),
        el.majority_threshold_pct || t.majorityMin, totalEligibleShare
      );
      elections.push(el);
    }
    sortByCreatedDesc(elections);

    const eligibleMembers = directory.filter(m => Number(m.share_percentage || 0) >= t.candidateMin);

    const cardsHtml = elections.map(el => {
      const startMs = E.toTimestampMs(el.starts_at);
      const endMs = E.toTimestampMs(el.ends_at);
      const nowMs = Date.now();
      const votingWindowOpen = el.status === 'open' && (!startMs || nowMs >= startMs) && (!endMs || nowMs < endMs);
      const candidates = el._calc.ranked || [];
      const alreadyNominated = candidates.some(c => c.uid === user.uid);
      const myEligible = Number(profile.share_percentage || 0) >= Number(el.min_candidate_share_pct || t.candidateMin);
      const liveDecided = el.status === 'open' && el._calc && el._calc.decided;
      const canCancelDraft = el.status === 'nominations' && (isOwner || el.created_by === user.uid);

      return `
        <div class="card mb-2">
          <div class="flex items-center justify-between flex-wrap gap-2">
            <div class="flex items-center gap-1 flex-wrap">
              <h4>${E.escapeHtml(el.title)}</h4>
              ${E.statusBadge(el.status)}
              ${liveDecided ? `<span class="badge badge-amber">Projected: ${E.escapeHtml(el._calc.status.toUpperCase())}</span>` : ''}
            </div>
            ${['open', 'nominations'].includes(el.status) && endMs ? `<span class="countdown-pill" data-countdown-end="${endMs}">…</span>` : ''}
          </div>
          <p class="text-sm text-muted mt-1">${E.escapeHtml(el.description || '')}</p>
          <div class="text-xs text-muted mt-1">
            Min Candidate Share: <strong>${E.escapeHtml(el.min_candidate_share_pct || t.candidateMin)}%</strong> • Majority Required: <strong>&gt;${E.escapeHtml(el.majority_threshold_pct || t.majorityMin)}%</strong> • Ballots: <strong>${el._votes.length}</strong>
            ${startMs ? ` • Starts: ${E.formatDateTime(startMs)}` : ''} • Deadline: ${E.formatDateTime(endMs)}
          </div>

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
                    ${votingWindowOpen && !el._myVote && profile.can_vote !== false && profile.frozen_voting !== true
                      ? `<button class="btn btn-primary btn-sm" data-vote-elec="${el.id}" data-cand="${E.escapeHtml(c.uid)}" data-cand-name="${E.escapeHtml(c.display_name)}">Vote</button>`
                      : ''}
                  </div>
                </div>
                <div class="progress-track mt-1"><div class="progress-fill" style="width:${Math.min(100, (Number(c.votes_share_pct || 0) / Math.max(1, totalEligibleShare)) * 100)}%;"></div></div>
              </div>
            `).join('') || `<p class="text-sm text-muted">No candidates nominated yet.</p>`}
          </div>

          ${el.result_summary ? `<div class="alert ${el.status === 'passed' ? 'alert-green' : 'alert-amber'} mt-2 text-sm">${E.escapeHtml(el.result_summary)}</div>` : (liveDecided ? `<div class="alert alert-amber mt-2 text-sm"><strong>Protected Election Adjudication:</strong> ${E.escapeHtml(el._calc.reason)} For security, Owner role transfers are finalized exclusively by trusted server-side Admin SDK / Cloud Functions after auditing immutable ballots.</div>` : '')}
          <div class="flex items-center flex-wrap gap-2 mt-2">
            ${el._myVote ? `<span class="badge badge-blue">Your immutable ballot has been recorded (${E.formatPct(el._myVote.share_pct)})</span>` : ''}
            ${el.status === 'open' && !el._myVote && !votingWindowOpen ? `<span class="text-xs text-muted">${startMs > nowMs ? `Voting opens ${E.formatDateTime(startMs)}.` : 'Voting window closed.'}</span>` : ''}
            ${el.status === 'nominations' && myEligible && !alreadyNominated ? `<button class="btn btn-soft btn-sm" data-self-nom="${el.id}">Self-Nominate</button>` : ''}
            ${el.status === 'nominations' ? `<button class="btn btn-secondary btn-sm" data-member-nom="${el.id}">Nominate Eligible Member</button>` : ''}
            ${el.status === 'nominations' && (el.created_by === user.uid || isOwner) && candidates.length > 0 ? `<button class="btn btn-primary btn-sm" data-open-elec="${el.id}">Open Voting</button>` : ''}
            ${canCancelDraft ? `<button class="btn btn-secondary btn-sm" data-cancel-elec="${el.id}">Cancel Draft</button>` : ''}
            ${el.status === 'passed' && !el.role_applied ? `<span class="badge badge-amber">Awaiting Server Adjudication</span>` : ''}
            ${el.role_applied ? `<span class="badge badge-green">Owner Role Updated</span>` : ''}
          </div>
        </div>
      `;
    }).join('');

    content.innerHTML = `
      <div class="card mb-2 flex items-center justify-between flex-wrap gap-2">
        <div>
          <h3>Board Member → Owner Election</h3>
          <p class="text-sm text-muted mt-1">Only shareholders holding at least <strong>${t.candidateMin}%</strong> equity are eligible as Owner candidates (${eligibleMembers.length} currently eligible). No winner is declared if the required majority is not met by the deadline.</p>
        </div>
        <button id="new-election-btn" class="btn btn-primary">+ New Owner Election</button>
      </div>
      ${cardsHtml || `<div class="card">${E.renderEmptyState('No Owner elections yet', 'Start an election to nominate eligible shareholders holding ≥25% equity.')}</div>`}
    `;

    document.getElementById('new-election-btn').onclick = () => openNewElectionModal(content, directory, totalEligibleShare, t.candidateMin);
    content.querySelectorAll('[data-self-nom]').forEach(btn => {
      btn.onclick = () => nominateCandidate(btn.dataset.selfNom, {
        uid: user.uid,
        display_name: String(profile.full_name || profile.display_name || user.email || 'Shareholder').slice(0, 120),
        share_percentage: Number(profile.share_percentage || 0)
      }, content, directory, totalEligibleShare);
    });
    content.querySelectorAll('[data-member-nom]').forEach(btn => {
      btn.onclick = () => openMemberNominateModal(btn.dataset.memberNom, eligibleMembers, content, directory, totalEligibleShare);
    });
    content.querySelectorAll('[data-open-elec]').forEach(btn => {
      btn.onclick = async () => {
        try {
          await db.collection('governance_elections').doc(btn.dataset.openElec).update({
            status: 'open',
            updated_at: firebase.firestore.FieldValue.serverTimestamp()
          });
          await E.logAudit('ELECTION_OPENED', 'governance', btn.dataset.openElec, {});
          E.showToast('Election voting opened.', 'success');
          await renderElections(content, directory, totalEligibleShare);
        } catch (err) {
          E.showToast(E.formatDbError(err, 'open-election', buildVoterContextTag(E.ctx.profile)), 'error');
        }
      };
    });
    content.querySelectorAll('[data-cancel-elec]').forEach(btn => {
      const el = elections.find(x => x.id === btn.dataset.cancelElec);
      if (el) btn.onclick = () => cancelDraftElection(el, content, directory, totalEligibleShare);
    });
    content.querySelectorAll('[data-vote-elec]').forEach(btn => {
      btn.onclick = () => castElectionVote(btn.dataset.voteElec, btn.dataset.cand, btn.dataset.candName, content, directory, totalEligibleShare);
    });
  }

  function openNewElectionModal(content, directory, totalEligibleShare, minShare) {
    const t = getMinGovernanceThresholds();
    const nowMs = Date.now();
    E.openModal('Start Board → Owner Election', `
      <div id="ef-error" class="alert alert-red hidden mb-2 text-sm"></div>
      <form id="el-form" class="flex flex-col gap-2">
        <div class="form-group"><label>Election Title *</label><input id="ef-title" class="form-control" required maxlength="200" placeholder="e.g., 2027 EduGM Owner Election" /></div>
        <div class="form-group"><label>Description</label><textarea id="ef-desc" class="form-control" rows="3" maxlength="10000"></textarea></div>
        <div class="form-grid">
          <div class="form-group"><label>Voting Start *</label><input id="ef-start" type="datetime-local" class="form-control" required value="${E.toLocalInputValue(nowMs - 60000)}" /></div>
          <div class="form-group"><label>Deadline *</label><input id="ef-end" type="datetime-local" class="form-control" required value="${E.toLocalInputValue(nowMs + 7 * 86400000)}" /></div>
          <div class="form-group"><label>Min Candidate Share % (min ${t.candidateMin}%)</label><input id="ef-min" type="number" min="${t.candidateMin}" max="100" class="form-control" required value="${minShare}" /></div>
          <div class="form-group"><label>Required Majority % (min ${t.majorityMin}%)</label><input id="ef-maj" type="number" min="${t.majorityMin}" max="100" class="form-control" required value="${t.majorityMin}" /></div>
        </div>
        <div class="flex justify-end gap-2 mt-2">
          <button type="button" class="btn btn-secondary" onclick="EduGM.closeModal()">Cancel</button>
          <button id="ef-submit" type="submit" class="btn btn-primary">Create Election</button>
        </div>
      </form>
    `);
    document.getElementById('el-form').onsubmit = async (e) => {
      e.preventDefault();
      const errBox = document.getElementById('ef-error');
      const submitBtn = document.getElementById('ef-submit');
      errBox.classList.add('hidden');
      submitBtn.disabled = true;
      submitBtn.textContent = 'Creating…';
      let step = 'validate-inputs';
      try {
        const sMs = resolveStartTimestampMs(document.getElementById('ef-start').value);
        const eMs = Date.parse(document.getElementById('ef-end').value);
        const minCand = Number(document.getElementById('ef-min').value);
        const maj = Number(document.getElementById('ef-maj').value);
        if (!sMs || !eMs || eMs <= sMs) throw new Error('Deadline must be after voting start.');
        if (Number.isNaN(minCand) || minCand < t.candidateMin || minCand > 100) {
          throw new Error(`Min candidate share must be between ${t.candidateMin}% and 100%.`);
        }
        if (Number.isNaN(maj) || maj < t.majorityMin || maj > 100) {
          throw new Error(`Required majority must be between ${t.majorityMin}% and 100%.`);
        }

        step = 'refresh-profile';
        const profile = await refreshMyProfile();
        ensureActiveVoterProfile(profile, true);

        step = 'create-election';
        const nowTs = firebase.firestore.FieldValue.serverTimestamp();
        const ref = await E.ctx.db.collection('governance_elections').add({
          title: document.getElementById('ef-title').value.trim().slice(0, 200),
          description: document.getElementById('ef-desc').value.trim().slice(0, 10000),
          created_by: E.ctx.user.uid,
          creator_name: String(profile.full_name || profile.display_name || E.ctx.user.email || 'Shareholder').slice(0, 120),
          status: 'nominations',
          min_candidate_share_pct: minCand,
          majority_threshold_pct: maj,
          candidates: [],
          starts_at: firebase.firestore.Timestamp.fromMillis(sMs),
          ends_at: firebase.firestore.Timestamp.fromMillis(eMs),
          total_voted_share_pct: 0,
          role_applied: false,
          created_at: nowTs,
          updated_at: nowTs
        });
        await E.logAudit('ELECTION_CREATED', 'governance', ref.id, {});
        E.closeModal();
        E.showToast('Election created in Nominations phase.', 'success');
        await renderElections(content, directory, totalEligibleShare);
      } catch (err) {
        errBox.textContent = E.formatDbError(err, step, buildVoterContextTag(E.ctx.profile));
        errBox.classList.remove('hidden');
        submitBtn.disabled = false;
        submitBtn.textContent = 'Create Election';
      }
    };
  }

  function cancelDraftElection(el, content, directory, totalEligibleShare) {
    E.confirmAction({
      title: `Cancel Draft Election: ${el.title}`,
      message: 'Cancel this election while it is still in the Nominations phase?',
      confirmLabel: 'Cancel Draft',
      danger: true,
      onConfirm: async () => {
        try {
          await E.ctx.db.collection('governance_elections').doc(el.id).update({
            status: 'cancelled',
            result_summary: 'Draft election cancelled during nominations phase.',
            updated_at: firebase.firestore.FieldValue.serverTimestamp()
          });
          await E.logAudit('ELECTION_CANCELLED', 'governance', el.id, {});
          E.showToast('Draft election cancelled.', 'success');
          await renderElections(content, directory, totalEligibleShare);
        } catch (err) {
          throw new Error(E.formatDbError(err, 'cancel-election', buildVoterContextTag(E.ctx.profile)));
        }
      }
    });
  }

  async function nominateCandidate(elecId, cand, content, directory, totalEligibleShare) {
    try {
      const ref = E.ctx.db.collection('governance_elections').doc(elecId);
      const snap = await ref.get();
      if (!snap.exists) throw new Error('Election not found.');
      const el = snap.data();
      if (el.status !== 'nominations') throw new Error(`Nominations are closed (status: ${el.status}).`);
      let liveCandShare = Number(cand.share_percentage || 0);
      if (E.ctx.profile && (E.ctx.profile.role === 'owner' || cand.uid === E.ctx.user.uid)) {
        const cSnap = await E.ctx.db.collection('users').doc(cand.uid).get();
        if (cSnap.exists && typeof cSnap.data().share_percentage === 'number') {
          liveCandShare = cSnap.data().share_percentage;
        }
      }
      const minReq = Math.max(25, Number(el.min_candidate_share_pct || 25));
      if (liveCandShare < minReq) {
        E.showToast(`Candidate does not meet the ${minReq}% minimum shareholding requirement (live share: ${liveCandShare.toFixed(2)}%).`, 'error');
        return;
      }
      const existing = Array.isArray(el.candidates) ? [...el.candidates] : [];
      if (existing.some(c => c.uid === cand.uid)) { E.showToast('Already nominated.', 'error'); return; }
      existing.push({
        uid: cand.uid,
        display_name: String(cand.display_name || 'Member').slice(0, 120),
        share_percentage: liveCandShare,
        nominated_by: E.ctx.user.uid
      });
      await ref.update({ candidates: existing, updated_at: firebase.firestore.FieldValue.serverTimestamp() });
      await E.logAudit('CANDIDATE_NOMINATED', 'governance', cand.uid, { elecId });
      E.showToast(`${cand.display_name} nominated.`, 'success');
      await renderElections(content, directory, totalEligibleShare);
    } catch (err) {
      E.showToast(E.formatDbError(err, 'nominate-candidate', buildVoterContextTag(E.ctx.profile)), 'error');
    }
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
    const profile = await refreshMyProfile();
    let previewShare = 0;
    try {
      previewShare = ensureActiveVoterProfile(profile, false);
    } catch (err) {
      E.showToast(err.message, 'error');
      return;
    }
    const uid = E.ctx.user.uid;
    E.confirmAction({
      title: `Confirm Election Ballot: ${candName}`,
      message: `Cast your immutable share-weighted ballot (${previewShare.toFixed(2)}%) for ${candName}? Only one ballot per shareholder is permitted.`,
      confirmLabel: 'Cast Ballot',
      onConfirm: async () => {
        try {
          const freshProfile = await refreshMyProfile();
          const myShare = ensureActiveVoterProfile(freshProfile, false);
          const ref = E.ctx.db.collection('governance_elections').doc(elecId);
          const elSnap = await ref.get();
          if (!elSnap.exists) throw new Error('Election not found.');
          const el = elSnap.data();
          if (el.status !== 'open') throw new Error(`Election is not open for voting (status: ${el.status}).`);
          const startMs = E.toTimestampMs(el.starts_at);
          const endMs = E.toTimestampMs(el.ends_at);
          if (startMs && Date.now() < startMs) throw new Error(`Voting opens at ${E.formatDateTime(startMs)}.`);
          if (endMs && Date.now() >= endMs) throw new Error(`Voting deadline passed at ${E.formatDateTime(endMs)}.`);

          await ref.collection('votes').doc(uid).set({
            uid,
            candidate_uid: candUid,
            candidate_name: String(candName || '').slice(0, 120),
            share_pct: myShare,
            voter_name: String(freshProfile.full_name || freshProfile.display_name || E.ctx.user.email || 'Shareholder').slice(0, 120),
            voted_at: firebase.firestore.FieldValue.serverTimestamp()
          });
          await E.logAudit('ELECTION_VOTE_CAST', 'governance', elecId, { candidate_uid: candUid, share_pct: myShare });
          E.showToast('Immutable election ballot recorded! Live tallies updated.', 'success');
          await renderElections(content, directory, totalEligibleShare);
        } catch (err) {
          throw new Error(E.formatDbError(err, 'cast-election-vote', buildVoterContextTag(E.ctx.profile)));
        }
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

    const [pDocs, rDocs, eDocs] = await Promise.all([
      safeGetCollectionDocs(db.collection('proposals')),
      safeGetCollectionDocs(db.collection('removal_votes')),
      safeGetCollectionDocs(db.collection('governance_elections'))
    ]);

    for (const d of pDocs) {
      try {
        const v = await db.collection('proposals').doc(d.id).collection('votes').doc(uid).get();
        if (v.exists) rows.push({ type: 'Proposal', title: d.data().title, choice: String(v.data().choice || '').toUpperCase(), weight: v.data().share_pct, status: d.data().status, at: v.data().voted_at });
      } catch (_) {}
    }
    for (const d of rDocs) {
      try {
        const v = await db.collection('removal_votes').doc(d.id).collection('votes').doc(uid).get();
        if (v.exists) rows.push({ type: `${d.data().target_type === 'owner' ? 'Owner' : 'Investor'} Removal`, title: d.data().target_name, choice: String(v.data().choice || '').toUpperCase(), weight: v.data().share_pct, status: d.data().status, at: v.data().voted_at });
      } catch (_) {}
    }
    for (const d of eDocs) {
      try {
        const v = await db.collection('governance_elections').doc(d.id).collection('votes').doc(uid).get();
        if (v.exists) {
          const cand = (d.data().candidates || []).find(c => c.uid === v.data().candidate_uid);
          rows.push({ type: 'Owner Election', title: d.data().title, choice: cand ? cand.display_name : v.data().candidate_uid, weight: v.data().share_pct, status: d.data().status, at: v.data().voted_at });
        }
      } catch (_) {}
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
