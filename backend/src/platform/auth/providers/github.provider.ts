import { ForbiddenError, UnauthorizedError } from '../../../core/errors';
import type {
  BuildAuthorizeUrlParams,
  ExchangeCodeParams,
  OAuthProfile,
  OAuthProvider,
} from './oauthProvider';

const GITHUB_ISSUER = 'https://github.com/login/oauth';
const GITHUB_AUTHORIZE_URL = 'https://github.com/login/oauth/authorize';
const GITHUB_TOKEN_URL = 'https://github.com/login/oauth/access_token';
const GITHUB_USER_URL = 'https://api.github.com/user';
const GITHUB_EMAILS_URL = 'https://api.github.com/user/emails';

export interface GitHubProviderConfig {
  clientId: string;
  clientSecret: string;
  fetchImpl?: typeof fetch;
}

interface GitHubUserResponse {
  id: number;
  login: string;
  name: string | null;
  email: string | null;
  avatar_url?: string;
}

interface GitHubEmailItem {
  email: string;
  primary: boolean;
  verified: boolean;
}

export class GitHubProvider implements OAuthProvider {
  readonly id = 'github' as const;
  readonly displayName = 'GitHub';

  private readonly config: GitHubProviderConfig;
  private readonly fetchFn: typeof fetch;

  constructor(config: GitHubProviderConfig) {
    this.config = config;
    this.fetchFn = config.fetchImpl ?? ((...args) => fetch(...args));
  }

  isConfigured(): boolean {
    return Boolean(this.config.clientId && this.config.clientSecret);
  }

  async buildAuthorizeUrl(params: BuildAuthorizeUrlParams): Promise<string> {
    const url = new URL(GITHUB_AUTHORIZE_URL);
    url.searchParams.set('client_id', this.config.clientId);
    url.searchParams.set('redirect_uri', params.redirectUri);
    url.searchParams.set('scope', 'read:user user:email');
    url.searchParams.set('state', params.state);
    url.searchParams.set('code_challenge', params.codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
    return url.toString();
  }

  async exchangeCode(params: ExchangeCodeParams): Promise<OAuthProfile> {
    // Validate RFC 9207 issuer parameter when provided by GitHub
    if (
      params.expectedIssuerParam &&
      params.expectedIssuerParam.replace(/\/+$/, '') !== GITHUB_ISSUER
    ) {
      throw new UnauthorizedError('GitHub OAuth issuer mismatch.');
    }

    const tokenRes = await this.fetchFn(GITHUB_TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        client_id: this.config.clientId,
        client_secret: this.config.clientSecret,
        code: params.code,
        redirect_uri: params.redirectUri,
        code_verifier: params.codeVerifier,
      }),
    });

    if (!tokenRes.ok) {
      throw new UnauthorizedError(
        `GitHub token exchange failed (${tokenRes.status}).`,
      );
    }

    const tokenJson = (await tokenRes.json()) as {
      access_token?: string;
      error?: string;
      error_description?: string;
    };

    if (!tokenJson.access_token) {
      throw new UnauthorizedError(
        tokenJson.error_description ?? 'GitHub did not return an access_token.',
      );
    }

    const authHeaders = {
      Authorization: `Bearer ${tokenJson.access_token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'AntFlow-Control-Plane',
    };

    const [userRes, emailsRes] = await Promise.all([
      this.fetchFn(GITHUB_USER_URL, { headers: authHeaders }),
      this.fetchFn(GITHUB_EMAILS_URL, { headers: authHeaders }),
    ]);

    if (!userRes.ok) {
      throw new UnauthorizedError(`Failed to fetch GitHub user profile (${userRes.status}).`);
    }

    const user = (await userRes.json()) as GitHubUserResponse;
    let verifiedEmail: string | null = null;

    if (emailsRes.ok) {
      const emails = (await emailsRes.json()) as GitHubEmailItem[];
      const primaryVerified = emails.find((e) => e.primary && e.verified);
      const anyVerified = emails.find((e) => e.verified);
      verifiedEmail = (primaryVerified ?? anyVerified)?.email?.toLowerCase() ?? null;
    }

    if (!verifiedEmail) {
      throw new ForbiddenError(
        'A verified email address on your GitHub account is required to sign in.',
      );
    }

    return {
      provider: 'github',
      providerSubjectId: String(user.id),
      email: verifiedEmail,
      emailVerified: true,
      displayName: user.name?.trim() || user.login || verifiedEmail.split('@')[0] || 'User',
      avatarUrl: user.avatar_url,
    };
  }
}
