# EduGM – Investor Management & Shareholder Governance Portal

Complete, responsive, blue-and-white corporate portal for invitation-first investor onboarding, payment verification, shareholding management, **CodeBihin Intra Fast Sign**, protected governance voting, withdrawal management, and append-only audit compliance.

## File Structure (`www/funding/`)
- `index.html` — Responsive shell, Email/Password sign-in, invited application form, loading & modal system.
- `style.css` — Apple-inspired corporate blue (`#2457D8`, `#2D3663`, `#144EE0`, `#F2F5FF`) & white (`#FFFFFF`, `#F8FAFC`, `#26324B`) design system.
- `config.js` — Firebase Web SDK config, configurable **CodeBihin Intra Fast Sign** endpoint, default governance parameters, and withdrawal rules. *(Never store secrets here.)*
- `utils.js` — Sanitization (`escapeHtml`/`safeUrl`), INR/date formatting, 9-step status stepper, pure shareholding & pool cap math, vote/election declaration logic, CSV export, file validation, Intra Fast Sign client, and audit helper.
- `governance.js` — Proposals (30% support gate, shareholder invitations, acceptances, live countdown, immutable ballots, auto-declaration), Protected **Owner Removal Vote** (allegation + proof required, Owner can participate, demotes to `board_member` preserving equity), Protected **Investor Removal Vote** (allegation + proof required — invested shareholders cannot be removed without a vote), **Board → Owner Election** (≥25% candidate eligibility, self/member nomination, no winner without majority by deadline), and Voting History.
- `views-owner.js` — Owner Overview, Invitations & 9-status Applications Pipeline, Shareholding Cap Table & First-Time Owner Share Adjustment, Separated Investment Ledger + Reversal/Correction Entries, Agreements & Fast Sign Upload/Send, Withdrawals + Manual Repayment Recording, Notices Composer, 2-Pane Private Messages, Admin Security & Account Controls, and Append-Only Audit Trail with CSV Export.
- `views-investor.js` — Investor Overview, Profile & Permissions, My Investments (Equity/Loan/Donation), Agreements (in-portal reader, Fast Sign, Decline with reason), Notices, 1-to-1 Private Messages, Withdrawals (category rules & info resubmission), and Applicant Status Tracker.
- `app.js` — Bootstrap, Firebase Auth (Email/Password only), Invite Token verification & restricted Applicant account creation, Hash Router (`#overview`, `#applications`, `#shareholding`, `#investments`, `#agreements`, `#voting`, `#withdrawals`, `#notices`, `#messages`, `#security`, `#audit`, `#profile`, `#status`).

Root Firebase files:
- `firestore.rules` — Strict RBAC, PII isolation via `shareholders_public` and `invitations_private`, invite-only application gate, immutable ballots, append-only audit & financial logs, proof-backed removal vote gate, and locked client-side Owner takeover protection.
- `storage.rules` — Private document protection for `/applications/`, `/agreements/`, `/governance_proofs/`, `/withdrawals/`.
- `firebase.json` — CLI deployment mapping.

> **Security Note on Server-Side Adjudication:** In static hosting mode (GitHub Pages without Cloud Functions), Firestore rules block all unauthorized client-side Owner role promotions/demotions, fake agreement signatures on unsent documents, and spoofed vote declarations. For automated end-to-end tally declaration, Owner removal/election role swaps, and signed CodeBihin Intra Fast Sign webhooks, deploy trusted Firebase Cloud Functions (Admin SDK).

## Required Setup in Firebase (`edugm-unitools-donations`)
1. **Authentication**: Enable **Email/Password** sign-in provider.
2. **Create First Owner Account**:
   - Create user in **Authentication → Users** (e.g., `admin@codebihin.in`).
   - Add document in Firestore `users/{UID}`:
     ```json
     {
       "uid": "<UID>",
       "email": "admin@codebihin.in",
       "full_name": "EduGM Owner",
       "display_name": "EduGM Owner",
       "role": "owner",
       "account_status": "active",
       "share_percentage": 60,
       "verified_investment_inr": 0,
       "can_invest": true,
       "can_withdraw": true,
       "can_vote": true,
       "can_create_proposals": true
     }
     ```
   - Add matching non-PII entry in `shareholders_public/{UID}`:
     ```json
     {
       "uid": "<UID>",
       "display_name": "EduGM Owner",
       "role": "owner",
       "share_percentage": 60,
       "account_status": "active",
       "eligible_owner_candidate": true
     }
     ```
3. **Deploy Security Rules**:
   ```bash
   npx -y firebase-tools@latest deploy --only firestore:rules,storage --project edugm-unitools-donations
   ```
4. **CodeBihin Intra Fast Sign**:
   - Set `intraFastSign.enabled: true` and `intraFastSign.apiBaseUrl` in `www/funding/config.js` to your live official endpoint.
   - Expected JSON responses:
     - `POST /envelopes` → `{ "envelope_id": "...", "status": "sent" }`
     - `POST /envelopes/{id}/sign` → `{ "verification_id": "...", "signed_file_url": "https://...", "status": "signed" }`
   - Until enabled, the portal explicitly refuses to fabricate a signature.

## Local Checks
Verify JS syntax and core business-logic invariants:
```bash
for f in www/funding/*.js; do node --check "$f"; done
```
