// EduGM Investor Management & Shareholder Governance Portal Configuration
// Never put private service-role keys or secrets in this frontend file.

window.EDUGM_CONFIG = {
  // Firebase Web App Configuration (edugm-unitools-donations)
  // Replace apiKey and appId with your Firebase Console Web App values if needed.
  firebase: {
    apiKey: "AIzaSyDsQLCOXUOFnAxiQ95nDDBkqtn-7_a7tPs",
    authDomain: "edugm-unitools-donations.firebaseapp.com",
    projectId: "edugm-unitools-donations",
    storageBucket: "edugm-unitools-donations.firebasestorage.app",
    messagingSenderId: "359466843038",
    appId: "1:359466843038:web:edugm-investor-portal"
  },

  // CodeBihin Intra Fast Sign Configuration
  // Configure your real Intra Fast Sign API endpoint here.
  // The portal will never fabricate a signature or mark a document signed without a valid API response.
  intraFastSign: {
    enabled: false,
    apiBaseUrl: "https://sign.codebihin.in/api/v1",
    createRequestPath: "/envelopes",
    signPath: "/envelopes/{id}/sign",
    statusPath: "/envelopes/{id}/status"
  },

  // Governance & Shareholding Defaults
  governance: {
    ownerDefaultSharePct: 60,
    investorPoolMaxPct: 40,
    proposalSupportMinPct: 30,
    ownerCandidateMinSharePct: 25,
    equityFundingTargetInr: 1000000
  }
};
