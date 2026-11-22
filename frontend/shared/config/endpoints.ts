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
    create: '/workers',
    delete: (workerId: string) => `/workers/${encodeURIComponent(workerId)}`,
    updateProfile: (workerId: string) => `/workers/${encodeURIComponent(workerId)}`,
    transitionLifecycle: (workerId: string) =>
      `/workers/${encodeURIComponent(workerId)}/lifecycle`,
    createJdVersion: (workerId: string) =>
      `/workers/${encodeURIComponent(workerId)}/jd-versions`,
    grantCapabilities: (workerId: string) =>
      `/workers/${encodeURIComponent(workerId)}/grants`,
    revokeGrant: (workerId: string, grantId: string) =>
      `/workers/${encodeURIComponent(workerId)}/grants/${encodeURIComponent(grantId)}/revoke`,
    templates: '/workers/templates',
  },
  security: {
    health: '/security/health',
    targets: '/security/targets',
    canvas: '/security/canvas',
    validateCanvas: '/security/canvas/validate',
    resetCanvas: '/security/canvas/reset',
    audits: '/security/audits',
    sessionDetail: (sessionId: string) =>
      `/security/sessions/${encodeURIComponent(sessionId)}`,
    sessionEvents: (sessionId: string, cursor = 0) =>
      `/security/sessions/${encodeURIComponent(sessionId)}/events?cursor=${Math.max(0, Math.floor(cursor))}`,
    cancelSession: (sessionId: string) =>
      `/security/sessions/${encodeURIComponent(sessionId)}/cancel`,
    approvalDecision: (approvalId: string) =>
      `/security/approvals/${encodeURIComponent(approvalId)}/decision`,
    tt77Report: (
      sessionId: string,
      format: 'markdown' | 'json' | 'patch' = 'markdown',
      findingId?: string,
    ) => {
      const params = new URLSearchParams({ format });
      if (findingId) {
        params.set('findingId', findingId);
      }
      return `/security/sessions/${encodeURIComponent(sessionId)}/report/tt77?${params.toString()}`;
    },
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
