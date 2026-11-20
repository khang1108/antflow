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
} as const;
