import { createPublicKey, createVerify, type JsonWebKey } from 'node:crypto';
import { ForbiddenError, UnauthorizedError } from '../../../core/errors';
import type { Clock } from '../../../core/security';
import type {
  BuildAuthorizeUrlParams,
  ExchangeCodeParams,
  OAuthProfile,
  OAuthProvider,
  OAuthProviderId,
} from './oauthProvider';

interface OidcDiscoveryDoc {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
  userinfo_endpoint?: string;
}

interface JwkWithKid extends JsonWebKey {
  kid?: string;
  alg?: string;
  use?: string;
}

interface JwtHeader {
  alg?: string;
  kid?: string;
  typ?: string;
}

interface OidcIdTokenClaims {
  iss?: string;
  aud?: string | string[];
  sub?: string;
  exp?: number;
  iat?: number;
  nonce?: string;
  email?: string;
  email_verified?: boolean | string;
  name?: string;
  preferred_username?: string;
  picture?: string;
}

export interface OidcProviderConfig {
  id: OAuthProviderId;
  displayName: string;
  issuerUrl: string;
  clientId: string;
  clientSecret: string;
  scopes?: string[];
  allowedDomains?: string[];
  defaultOrgPolicy?: {
    orgId?: string;
    orgName?: string;
    defaultRoles: string[];
  };
  fetchImpl?: typeof fetch;
  clock?: Clock;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const json = Buffer.from(segment, 'base64url').toString('utf8');
  return JSON.parse(json) as T;
}

function getNodeVerifyAlg(alg: string | undefined): string {
  switch (alg) {
    case 'RS256':
    case 'ES256':
      return 'RSA-SHA256';
    case 'RS384':
    case 'ES384':
      return 'RSA-SHA384';
    case 'RS512':
    case 'ES512':
      return 'RSA-SHA512';
    default:
      throw new UnauthorizedError(`Unsupported ID token algorithm: ${alg ?? 'unknown'}.`);
  }
}

export class OidcProvider implements OAuthProvider {
  readonly id: OAuthProviderId;
  readonly displayName: string;
  readonly defaultOrgPolicy?: OidcProviderConfig['defaultOrgPolicy'];

  private readonly config: OidcProviderConfig;
  private readonly fetchFn: typeof fetch;
  private discoveryCache: OidcDiscoveryDoc | null = null;
  private jwksCache: JwkWithKid[] | null = null;

  constructor(config: OidcProviderConfig) {
    this.id = config.id;
    this.displayName = config.displayName;
    this.defaultOrgPolicy = config.defaultOrgPolicy;
    this.config = config;
    this.fetchFn = config.fetchImpl ?? ((...args) => fetch(...args));
  }

  isConfigured(): boolean {
    return Boolean(
      this.config.issuerUrl && this.config.clientId && this.config.clientSecret,
    );
  }

  async buildAuthorizeUrl(params: BuildAuthorizeUrlParams): Promise<string> {
    const discovery = await this.getDiscovery();
    const url = new URL(discovery.authorization_endpoint);
    const scopes = this.config.scopes ?? ['openid', 'email', 'profile'];

    url.searchParams.set('client_id', this.config.clientId);
    url.searchParams.set('redirect_uri', params.redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', scopes.join(' '));
    url.searchParams.set('state', params.state);
    url.searchParams.set('nonce', params.nonce);
    url.searchParams.set('code_challenge', params.codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');

    return url.toString();
  }

  async exchangeCode(params: ExchangeCodeParams): Promise<OAuthProfile> {
    const discovery = await this.getDiscovery();

    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code: params.code,
      redirect_uri: params.redirectUri,
      client_id: this.config.clientId,
      client_secret: this.config.clientSecret,
      code_verifier: params.codeVerifier,
    });

    const tokenRes = await this.fetchFn(discovery.token_endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: body.toString(),
    });

    if (!tokenRes.ok) {
      throw new UnauthorizedError(
        `${this.displayName} token exchange failed (${tokenRes.status}).`,
      );
    }

    const tokenJson = (await tokenRes.json()) as {
      id_token?: string;
      access_token?: string;
    };

    if (!tokenJson.id_token) {
      throw new UnauthorizedError(
        `${this.displayName} did not return an id_token. Ensure 'openid' scope is enabled.`,
      );
    }

    const claims = await this.verifyIdToken(
      tokenJson.id_token,
      discovery,
      params.expectedNonce,
    );

    const email = claims.email?.trim().toLowerCase();
    const emailVerified =
      claims.email_verified === true || claims.email_verified === 'true';

    if (!claims.sub || !email) {
      throw new UnauthorizedError(
        `${this.displayName} ID token is missing required subject or email claim.`,
      );
    }

    if (!emailVerified) {
      throw new ForbiddenError(
        `${this.displayName} account email must be verified before signing in.`,
      );
    }

    if (this.config.allowedDomains && this.config.allowedDomains.length > 0) {
      const domain = email.split('@')[1]?.toLowerCase() ?? '';
      if (!this.config.allowedDomains.includes(domain)) {
        throw new ForbiddenError(
          `Email domain '${domain}' is not permitted for ${this.displayName}.`,
        );
      }
    }

    return {
      provider: this.id,
      providerSubjectId: claims.sub,
      email,
      emailVerified: true,
      displayName:
        claims.name?.trim() ||
        claims.preferred_username?.trim() ||
        email.split('@')[0] ||
        'User',
      avatarUrl: claims.picture,
    };
  }

  private async getDiscovery(): Promise<OidcDiscoveryDoc> {
    if (this.discoveryCache) {
      return this.discoveryCache;
    }
    const base = this.config.issuerUrl.replace(/\/+$/, '');
    const res = await this.fetchFn(`${base}/.well-known/openid-configuration`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new UnauthorizedError(
        `Failed to load OIDC discovery for ${this.displayName} (${res.status}).`,
      );
    }
    const doc = (await res.json()) as OidcDiscoveryDoc;
    this.discoveryCache = doc;
    return doc;
  }

  private async getJwks(jwksUri: string, forceRefresh = false): Promise<JwkWithKid[]> {
    if (this.jwksCache && !forceRefresh) {
      return this.jwksCache;
    }
    const res = await this.fetchFn(jwksUri, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new UnauthorizedError(
        `Failed to fetch JWKS for ${this.displayName} (${res.status}).`,
      );
    }
    const body = (await res.json()) as { keys?: JwkWithKid[] };
    const keys = Array.isArray(body.keys) ? body.keys : [];
    this.jwksCache = keys;
    return keys;
  }

  private async verifyIdToken(
    idToken: string,
    discovery: OidcDiscoveryDoc,
    expectedNonce: string,
  ): Promise<OidcIdTokenClaims> {
    const parts = idToken.split('.');
    if (parts.length !== 3) {
      throw new UnauthorizedError('Malformed OIDC id_token.');
    }

    const [headerB64, payloadB64, sigB64] = parts as [string, string, string];
    const header = decodeBase64UrlJson<JwtHeader>(headerB64);
    const claims = decodeBase64UrlJson<OidcIdTokenClaims>(payloadB64);

    let keys = await this.getJwks(discovery.jwks_uri);
    let jwk = header.kid ? keys.find((k) => k.kid === header.kid) : keys[0];

    if (!jwk && header.kid) {
      keys = await this.getJwks(discovery.jwks_uri, true);
      jwk = keys.find((k) => k.kid === header.kid);
    }

    if (!jwk) {
      throw new UnauthorizedError('No matching JWK found to verify OIDC id_token.');
    }

    const publicKey = createPublicKey({ key: jwk, format: 'jwk' });
    const verifier = createVerify(getNodeVerifyAlg(header.alg));
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();

    const signatureValid = verifier.verify(
      header.alg?.startsWith('ES')
        ? { key: publicKey, dsaEncoding: 'ieee-p1363' }
        : publicKey,
      Buffer.from(sigB64, 'base64url'),
    );

    if (!signatureValid) {
      throw new UnauthorizedError('Invalid OIDC id_token signature.');
    }

    const normalizedIss = claims.iss?.replace(/\/+$/, '');
    const expectedIss = discovery.issuer.replace(/\/+$/, '');
    if (normalizedIss !== expectedIss) {
      throw new UnauthorizedError('OIDC id_token issuer mismatch.');
    }

    const audiences = Array.isArray(claims.aud)
      ? claims.aud
      : claims.aud
        ? [claims.aud]
        : [];
    if (!audiences.includes(this.config.clientId)) {
      throw new UnauthorizedError('OIDC id_token audience mismatch.');
    }

    const nowSec = Math.floor((this.config.clock?.now().getTime() ?? Date.now()) / 1000);
    if (!claims.exp || claims.exp <= nowSec - 30) {
      throw new UnauthorizedError('OIDC id_token has expired.');
    }

    if (!claims.nonce || claims.nonce !== expectedNonce) {
      throw new UnauthorizedError('OIDC id_token nonce mismatch.');
    }

    return claims;
  }
}
