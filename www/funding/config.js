// EduGM Investor Management & Shareholder Governance Portal Configuration
// SECURITY: Never place private service-role keys, admin secrets, or API secrets in this frontend file.

window.EDUGM_CONFIG = {
  // Firebase Web App Configuration (edugm-unitools-donations)
  firebase: {
    apiKey: "AIzaSyBxdkXP48MtLOZwcNicQnBNQrXjjVf4C6E",
    authDomain: "edugm-unitools-donations.firebaseapp.com",
    projectId: "edugm-unitools-donations",
    storageBucket: "edugm-unitools-donations.firebasestorage.app",
    messagingSenderId: "359466843038",
    appId: "1:359466843038:web:ca3c5eee358ca5196f348f"
  },

  // Private Document Storage (Supabase project: maity-bhandar)
  // Files are stored in a private bucket ('edugm-documents') and authorized per Firebase ID token
  // via the edugm-storage Edge Function. Never place service_role keys in frontend code.
  supabaseStorage: {
    enabled: true,
    projectUrl: "https://lkmyvhlgquaqdhwtoqlo.supabase.co",
    functionUrl: "https://lkmyvhlgquaqdhwtoqlo.supabase.co/functions/v1/edugm-storage",
    bucket: "edugm-documents"
  },

  // CodeBihin Intra Fast Sign API Configuration
  // Set enabled: true and point apiBaseUrl to your live official Intra Fast Sign server.
  // Optional: configure authMode ('bearer-id-token' sends the signed-in user's Firebase ID token).
  // IMPORTANT: The portal never fabricates an API response or marks a document signed without valid verification evidence.
  intraFastSign: {
    enabled: false,
    apiBaseUrl: "https://sign.codebihin.in/api/v1",
    createRequestPath: "/envelopes",
    signPath: "/envelopes/{id}/sign",
    statusPath: "/envelopes/{id}/status",
    authMode: "bearer-id-token"
  },

  // Default Governance & Shareholding Rules
  // These defaults are used until Owner saves custom settings in portal_settings/governance.
  governance: {
    initialOwnerEmail: "admin@codebihin.in",
    ownerDefaultSharePct: 60,
    investorPoolMaxPct: 40,
    proposalSupportMinPct: 30,
    ownerCandidateMinSharePct: 25,
    majorityThresholdPct: 50,
    equityFundingTargetInr: 1000000,
    maxUploadMb: 10
  },

  // Category-specific withdrawal policy descriptions displayed before submitting a request
  withdrawalRules: {
    Equity: "Equity withdrawals are governed by the signed Shareholder Agreement. Repurchases or exits require Owner review and manual settlement; shares are never liquidated automatically.",
    Loan: "Loan repayments follow the tenure, interest, and notice schedule stated in your signed Loan Agreement. Repayments are recorded manually after verified bank transfer.",
    Donation: "Donations are generally non-refundable contributions. Any exceptional refund request requires documented justification and explicit Owner approval."
  }
};
