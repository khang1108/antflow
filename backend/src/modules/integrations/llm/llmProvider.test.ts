import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../../../app';
import { createVaultCrypto, maskSecretHint } from '../../../core/security';
import { humanPrincipals } from '../../../db/schema';
import { createDynamicLanguageModel } from '../../security-engine/llm/modelRegistry';

async function signUpUser(
  app: ReturnType<typeof buildApp>['app'],
  input: { orgName: string; displayName: string; email: string; password: string },
) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/sign-up',
    payload: input,
  });
  expect(res.statusCode).toBe(201);
  return res.json() as {
    token: string;
    session: { organization: { id: string }; principal: { id: string } };
  };
}

describe('VaultCrypto & Per-Engineer Dynamic LLM Providers', () => {
  it('encrypts/decrypts round-trip with AES-256-GCM and rejects tampered ciphertexts', () => {
    const masterKey = randomBytes(32);
    const vault = createVaultCrypto({ masterKey });
    const secret = 'sk-proj-super-secret-value-987654321';

    const ciphertext = vault.encrypt(secret);
    expect(ciphertext.startsWith('v1:')).toBe(true);
    expect(ciphertext).not.toContain(secret);
    expect(vault.decrypt(ciphertext)).toBe(secret);

    const parts = ciphertext.split(':');
    const flippedData = Buffer.from(parts[3]!, 'base64');
    flippedData[0] = (flippedData[0] ?? 0) ^ 0xff;
    const tampered = `${parts[0]}:${parts[1]}:${parts[2]}:${flippedData.toString('base64')}`;
    expect(() => vault.decrypt(tampered)).toThrow(/decryption failed/i);

    const wrongKeyVault = createVaultCrypto({ masterKey: randomBytes(32) });
    expect(() => wrongKeyVault.decrypt(ciphertext)).toThrow(/decryption failed/i);

    expect(maskSecretHint(secret)).toBe('sk-p...4321');
    expect(maskSecretHint('short')).toBe('****');
  });

  it('supports CRUD, strict per-engineer isolation, live /models fetch, connection test, and dynamic model instantiation without ever leaking keys', async () => {
    const rawGatewayKey = 'sk-gateway-live-secret-abcdef123456';
    const rawAnthropicKey = 'sk-ant-engineer-b-secret-xyz98765';

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const auth =
        init?.headers && typeof init.headers === 'object' && 'Authorization' in init.headers
          ? String((init.headers as Record<string, string>).Authorization)
          : '';

      if (url === 'https://gateway.internal.example/v1/models') {
        expect(auth).toBe(`Bearer ${rawGatewayKey}`);
        return new Response(
          JSON.stringify({
            data: [{ id: 'qwen2.5-coder:32b' }, { id: 'deepseek-r1' }, { id: 'gpt-4o' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('Unauthorized', { status: 401 });
    };

    const { app, container } = buildApp({
      llmFetchImpl: mockFetch,
    });

    const userA = await signUpUser(app, {
      orgName: 'MoMo Eng',
      displayName: 'Engineer A',
      email: 'a@eng.example',
      password: 'Password123!',
    });

    // Create second engineer in the SAME organization directly via authRepo/dbClient + sign-in
    const orgId = userA.session.organization.id;
    const nowIso = new Date().toISOString();
    const { saltHex, hashHex } = container.security.passwordHasher.hash('Password123!');
    await container.repositories.auth.createPrincipal({
      id: 'human_eng_b',
      orgId,
      email: 'b@eng.example',
      displayName: 'Engineer B',
      initials: 'EB',
      roles: ['org_admin'],
      authSource: 'local_session',
      passwordSalt: saltHex,
      passwordHash: hashHex,
      isActive: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    const signInB = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/sign-in',
      payload: { email: 'b@eng.example', password: 'Password123!' },
    });
    expect(signInB.statusCode).toBe(200);
    const userB = signInB.json() as { token: string; session: { principal: { id: string } } };

    // 1. User A creates an openai_compatible gateway config
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/llm/providers',
      headers: { Authorization: `Bearer ${userA.token}` },
      payload: {
        displayName: 'Company LiteLLM',
        provider: 'openai_compatible',
        baseUrl: 'https://gateway.internal.example/v1/',
        apiKey: rawGatewayKey,
        defaultModel: 'gpt-4o',
        isDefault: true,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const createdBody = createRes.json() as {
      provider: {
        id: string;
        displayName: string;
        provider: string;
        baseUrl: string;
        hasApiKey: boolean;
        apiKeyHint: string;
        defaultModel: string;
        isDefault: boolean;
      };
    };
    expect(createdBody.provider).toMatchObject({
      displayName: 'Company LiteLLM',
      provider: 'openai_compatible',
      baseUrl: 'https://gateway.internal.example/v1',
      hasApiKey: true,
      apiKeyHint: 'sk-g...3456',
      defaultModel: 'gpt-4o',
      isDefault: true,
    });
    expect(JSON.stringify(createdBody)).not.toContain(rawGatewayKey);

    const cfgId = createdBody.provider.id;

    // 2. List configs for User A vs User B (same org, strictly isolated per engineer!)
    const listARes = await app.inject({
      method: 'GET',
      url: '/api/v1/integrations/llm/providers',
      headers: { Authorization: `Bearer ${userA.token}` },
    });
    expect(listARes.statusCode).toBe(200);
    expect(listARes.json().providers).toHaveLength(1);
    expect(JSON.stringify(listARes.json())).not.toContain(rawGatewayKey);

    const listBRes = await app.inject({
      method: 'GET',
      url: '/api/v1/integrations/llm/providers',
      headers: { Authorization: `Bearer ${userB.token}` },
    });
    expect(listBRes.statusCode).toBe(200);
    expect(listBRes.json().providers).toHaveLength(0);

    // 3. Same-org Engineer B CANNOT access, update, list models, test, or delete Engineer A's config
    for (const req of [
      { method: 'PATCH' as const, url: `/api/v1/integrations/llm/providers/${cfgId}`, payload: { displayName: 'Hijacked' } },
      { method: 'GET' as const, url: `/api/v1/integrations/llm/providers/${cfgId}/models` },
      { method: 'POST' as const, url: `/api/v1/integrations/llm/providers/${cfgId}/test` },
      { method: 'DELETE' as const, url: `/api/v1/integrations/llm/providers/${cfgId}` },
    ]) {
      const blocked = await app.inject({
        ...req,
        headers: { Authorization: `Bearer ${userB.token}` },
      });
      expect(blocked.statusCode).toBe(404);
    }

    // 4. Live /v1/models fetch & connection test succeed cleanly
    const modelsRes = await app.inject({
      method: 'GET',
      url: `/api/v1/integrations/llm/providers/${cfgId}/models`,
      headers: { Authorization: `Bearer ${userA.token}` },
    });
    expect(modelsRes.statusCode).toBe(200);
    expect(modelsRes.json()).toEqual({
      models: ['gpt-4o', 'qwen2.5-coder:32b', 'deepseek-r1'],
      source: 'live',
    });

    const testRes = await app.inject({
      method: 'POST',
      url: `/api/v1/integrations/llm/providers/${cfgId}/test`,
      headers: { Authorization: `Bearer ${userA.token}` },
    });
    expect(testRes.statusCode).toBe(200);
    expect(testRes.json()).toMatchObject({ ok: true });
    expect(JSON.stringify(testRes.json())).not.toContain(rawGatewayKey);

    // 5. Dynamic model resolution instantiates models for both User A's gateway and Bedrock
    const resolvedGateway = await container.services.llmProvider.resolveLanguageModel(
      { orgId, principalId: userA.session.principal.id },
      { providerConfigId: cfgId, modelId: 'deepseek-r1' },
    );
    expect(resolvedGateway?.modelId).toBe('deepseek-r1');

    const dynamicBedrock = createDynamicLanguageModel({
      provider: 'bedrock',
      modelId: 'us.anthropic.claude-sonnet-4-5-20250929-v1:0',
      awsRegion: 'us-east-1',
      apiKey: 'bedrock-bearer-test',
    });
    expect(dynamicBedrock.modelId).toBe('us.anthropic.claude-sonnet-4-5-20250929-v1:0');

    // User B adds own Anthropic config; collectPrincipalSecrets gathers only own decrypted keys
    await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/llm/providers',
      headers: { Authorization: `Bearer ${userB.token}` },
      payload: {
        displayName: 'Personal Claude',
        provider: 'anthropic',
        apiKey: rawAnthropicKey,
        defaultModel: 'claude-sonnet-4-5-20250929',
        isDefault: true,
      },
    });
    const secretsA = await container.services.llmProvider.collectPrincipalSecrets(
      orgId,
      userA.session.principal.id,
    );
    expect(secretsA).toEqual([rawGatewayKey]);

    // 6. Update & Delete + audit trail never leaks API key
    const updateRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/integrations/llm/providers/${cfgId}`,
      headers: { Authorization: `Bearer ${userA.token}` },
      payload: { displayName: 'Renamed LiteLLM', clearApiKey: true },
    });
    expect(updateRes.statusCode).toBe(200);
    expect(updateRes.json().provider).toMatchObject({
      displayName: 'Renamed LiteLLM',
      hasApiKey: false,
      apiKeyHint: null,
    });

    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/integrations/llm/providers/${cfgId}`,
      headers: { Authorization: `Bearer ${userA.token}` },
    });
    expect(delRes.statusCode).toBe(204);

    const audits = await container.repositories.audits.listByOrg(orgId);
    const serializedAudits = JSON.stringify(audits);
    expect(serializedAudits).toContain('integration:llm:create');
    expect(serializedAudits).toContain('integration:llm:update');
    expect(serializedAudits).toContain('integration:llm:delete');
    expect(serializedAudits).not.toContain(rawGatewayKey);
    expect(serializedAudits).not.toContain(rawAnthropicKey);

    await app.close();
  });

  it('enforces org_admin RBAC on provider management while serving secret-blind available-models to members', async () => {
    const { app, container } = buildApp({ dbPath: ':memory:' });

    const admin = await signUpUser(app, {
      orgName: 'SecOps Org',
      displayName: 'Org Admin',
      email: 'admin@secops.example',
      password: 'Password123!',
    });
    const memberSignup = await signUpUser(app, {
      orgName: 'Temp Org',
      displayName: 'Regular Member',
      email: 'member@secops.example',
      password: 'Password123!',
    });

    // Move memberSignup into admin's org with ['member'] role and sign in fresh
    await container.dbClient.db
      .update(humanPrincipals)
      .set({
        orgId: admin.session.organization.id,
        rolesJson: JSON.stringify(['member']),
      })
      .where(eq(humanPrincipals.id, memberSignup.session.principal.id));

    const memberSignIn = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/sign-in',
      payload: { email: 'member@secops.example', password: 'Password123!' },
    });
    expect(memberSignIn.statusCode).toBe(200);
    const memberToken = (memberSignIn.json() as { token: string }).token;

    // Admin creates a provider with secret API key and base URL
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/llm/providers',
      headers: { Authorization: `Bearer ${admin.token}` },
      payload: {
        displayName: 'Corp OpenAI',
        provider: 'openai',
        baseUrl: 'https://private-proxy.internal/v1',
        apiKey: 'sk-corp-secret-9999999999',
        defaultModel: 'gpt-4.1',
        isDefault: true,
      },
    });
    expect(createRes.statusCode).toBe(201);

    // Member is blocked (403) from admin provider management routes
    const memberListRes = await app.inject({
      method: 'GET',
      url: '/api/v1/integrations/llm/providers',
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    expect(memberListRes.statusCode).toBe(403);

    const memberCreateRes = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/llm/providers',
      headers: { Authorization: `Bearer ${memberToken}` },
      payload: {
        displayName: 'Rogue Provider',
        provider: 'openai',
        apiKey: 'sk-rogue-key',
      },
    });
    expect(memberCreateRes.statusCode).toBe(403);

    // Member CAN fetch secret-blind available models for worker customization
    const availableRes = await app.inject({
      method: 'GET',
      url: '/api/v1/integrations/llm/available-models',
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    expect(availableRes.statusCode).toBe(200);
    const body = availableRes.json() as {
      providers: Array<Record<string, unknown>>;
    };
    expect(body.providers).toHaveLength(1);
    const providerEntry = body.providers[0]!;
    expect(providerEntry.displayName).toBe('Corp OpenAI');
    expect(providerEntry.provider).toBe('openai');
    expect(providerEntry.defaultModel).toBe('gpt-4.1');
    expect(providerEntry.models).toContain('gpt-4.1');
    expect(providerEntry).not.toHaveProperty('apiKeyHint');
    expect(providerEntry).not.toHaveProperty('encryptedApiKey');
    expect(providerEntry).not.toHaveProperty('baseUrl');
    expect(providerEntry).not.toHaveProperty('hasApiKey');

    await app.close();
  });
});
