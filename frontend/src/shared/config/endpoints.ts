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
  security: {
    targets: '/security/targets',
    agents: '/security/agents',
    agentSettings: '/security/agent-settings',
    telemetryDashboard: '/security/telemetry/dashboard',
    audits: '/security/audits',
    auditDetail: (auditRunId: string) => `/security/audits/${encodeURIComponent(auditRunId)}`,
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
