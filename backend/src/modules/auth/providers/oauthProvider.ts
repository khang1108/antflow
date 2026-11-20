export type OAuthProviderId = 'google' | 'fpt_sso' | 'github';

export interface OAuthProfile {
  provider: OAuthProviderId;
  providerSubjectId: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
  avatarUrl?: string;
}

export interface BuildAuthorizeUrlParams {
  state: string;
  codeChallenge: string;
  nonce: string;
  redirectUri: string;
}

export interface ExchangeCodeParams {
  code: string;
  codeVerifier: string;
  redirectUri: string;
  expectedNonce: string;
  expectedIssuerParam?: string;
}

export interface OAuthProvider {
  readonly id: OAuthProviderId;
  readonly displayName: string;
  readonly defaultOrgPolicy?: {
    orgId?: string;
    orgName?: string;
    defaultRoles: string[];
  };
  isConfigured(): boolean;
  buildAuthorizeUrl(params: BuildAuthorizeUrlParams): Promise<string>;
  exchangeCode(params: ExchangeCodeParams): Promise<OAuthProfile>;
}

export interface PublicOAuthProviderStatus {
  id: OAuthProviderId;
  displayName: string;
  configured: boolean;
}
