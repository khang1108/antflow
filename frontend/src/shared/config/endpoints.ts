export const API_ENDPOINTS = {
  auth: {
    status: '/auth/status',
    providers: '/auth/providers',
    signUp: '/auth/sign-up',
    signIn: '/auth/sign-in',
    me: '/auth/me',
    signOut: '/auth/sign-out',
    sessions: '/auth/sessions',
    revokeSession: (sessionId: string) =>
      `/auth/sessions/${encodeURIComponent(sessionId)}`,
    oauthStart: (provider: string) =>
      `/auth/oauth/${encodeURIComponent(provider)}/start`,
    oauthExchange: '/auth/oauth/exchange',
  },
  workers: {
    list: '/workers',
    capabilityCatalog: '/workers/capability-catalog',
    principals: '/workers/principals',
    detail: (workerId: string) => `/workers/${encodeURIComponent(workerId)}`,
    updateProfile: (workerId: string) => `/workers/${encodeURIComponent(workerId)}`,
    transitionLifecycle: (workerId: string) =>
      `/workers/${encodeURIComponent(workerId)}/lifecycle`,
    createJdVersion: (workerId: string) =>
      `/workers/${encodeURIComponent(workerId)}/jd-versions`,
    grantCapabilities: (workerId: string) =>
      `/workers/${encodeURIComponent(workerId)}/grants`,
    revokeGrant: (workerId: string, grantId: string) =>
      `/workers/${encodeURIComponent(workerId)}/grants/${encodeURIComponent(grantId)}/revoke`,
  },
  security: {
    targets: '/security/targets',
    telemetryDashboard: '/security/telemetry/dashboard',
    audits: '/security/audits',
    auditDetail: (auditRunId: string) => `/security/audits/${encodeURIComponent(auditRunId)}`,
    approvalDecision: (approvalId: string) =>
      `/security/approvals/${encodeURIComponent(approvalId)}/decision`,
  },
  integrations: {
    githubStatus: '/integrations/github/status',
    githubInstallStart: '/integrations/github/install/start',
    githubRepos: '/integrations/github/repos',
    githubDisconnect: '/integrations/github',
    llmAvailableModels: '/integrations/llm/available-models',
    llmProviders: '/integrations/llm/providers',
    llmProviderDetail: (id: string) =>
      `/integrations/llm/providers/${encodeURIComponent(id)}`,
    llmProviderModels: (id: string) =>
      `/integrations/llm/providers/${encodeURIComponent(id)}/models`,
    llmProviderTest: (id: string) =>
      `/integrations/llm/providers/${encodeURIComponent(id)}/test`,
  },
} as const;
