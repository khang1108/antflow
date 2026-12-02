import { NotFoundError } from '../../../core/errors';
import type {
  OAuthProvider,
  OAuthProviderId,
  PublicOAuthProviderStatus,
} from './oauthProvider';

export interface OAuthProviderRegistry {
  get(id: OAuthProviderId): OAuthProvider;
  listPublicStatus(): PublicOAuthProviderStatus[];
}

export function createOAuthProviderRegistry(
  providers: OAuthProvider[],
): OAuthProviderRegistry {
  const map = new Map<OAuthProviderId, OAuthProvider>();
  for (const provider of providers) {
    map.set(provider.id, provider);
  }

  return {
    get(id) {
      const provider = map.get(id);
      if (!provider) {
        throw new NotFoundError(`Unsupported OAuth provider: ${id}.`);
      }
      return provider;
    },

    listPublicStatus() {
      return Array.from(map.values()).map((provider) => ({
        id: provider.id,
        displayName: provider.displayName,
        configured: provider.isConfigured(),
      }));
    },
  };
}
