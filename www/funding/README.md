# EduGM – Investor Management & Shareholder Governance Portal

## Architecture & Security
- **Frontend**: Static HTML/CSS/JS (`www/funding/`) deployed via GitHub Actions to GitHub Pages.
- **Backend**: Firebase Authentication, Cloud Firestore, and Firebase Storage (`firestore.rules` enforces strict role-based access control and append-only `audit_logs`).
- **E-Signature**: Configurable **CodeBihin Intra Fast Sign** integration in `www/funding/config.js`.

## Key Governance Rules
1. **Invitation-First Onboarding**: Applicants cannot gain investor privileges by registering. They must be invited, submit the application, undergo Owner investigation, receive payment verification, and be explicitly activated by the Owner.
2. **Shareholding Pool**: Owner/admin reserve defaults to **60%**; Investor pool is capped at **40%**. The Owner can adjust their own share the first time when no investors are active.
3. **Owner Protection**: Once an investor is active, the Owner cannot be removed without a formal **Owner Removal Vote** with documented **allegation and proof**.
4. **Voting & Elections**: Proposals require **30%** supporting share before proceeding. Owner candidates in Board-to-Owner elections require **25%** minimum shareholding. All ballots are share-weighted and immutable.
5. **Audit Trail**: All financial, application, voting, and role-change events are recorded in an append-only `audit_logs` collection.

## Setup
1. Update `www/funding/config.js` with your Firebase Web App `apiKey` and `appId`.
2. Deploy `firestore.rules` to your Firebase project (`firebase deploy --only firestore:rules`).
3. Configure `intraFastSign` in `www/funding/config.js` with your live CodeBihin Intra Fast Sign API base URL.
