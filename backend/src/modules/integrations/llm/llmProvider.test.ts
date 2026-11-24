import { randomBytes } from 'node:crypto';
import { APICallError } from 'ai';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../../../app';
import { createVaultCrypto, maskSecretHint } from '../../../core/security';
import { humanPrincipals } from '../../../db/schema';
import {
  buildModelCallSettings,
  createDynamicLanguageModel,
} from '../../security-engine/llm/modelRegistry';
import { encodeRuntimeBindingRef } from '../../security-engine/workforce/workerProfiles';
import { ValidationError } from '../../../core/errors';
import { bedrockProfilesForRegion } from './bedrockInferenceProfiles';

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

describe('VaultCrypto & org-level LLM provider catalog', () => {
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

  it('supports CRUD shared by org admins, cross-org isolation, live /models fetch, connection test, and model resolution without ever leaking keys', async () => {
    const rawGatewayKey = 'sk-gateway-live-secret-abcdef123456';
    const rawAnthropicKey = 'sk-ant-engineer-b-secret-xyz98765';

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const auth = new Headers(init?.headers).get('authorization') ?? '';

      if (url === 'https://gateway.internal.example/v1/models') {
        expect(auth).toBe(`Bearer ${rawGatewayKey}`);
        return new Response(
          JSON.stringify({
            data: [{ id: 'qwen2.5-coder:32b' }, { id: 'deepseek-r1' }, { id: 'gpt-4o' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === 'https://gateway.internal.example/v1/chat/completions') {
        expect(auth).toBe(`Bearer ${rawGatewayKey}`);
        return new Response(
          JSON.stringify({
            id: 'chatcmpl-1',
            object: 'chat.completion',
            created: 0,
            model: 'gpt-4o',
            choices: [{ index: 0, message: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' }],
            usage: { prompt_tokens: 3, completion_tokens: 1, total_tokens: 4 },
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
        allowedModels: ['gpt-4o', 'deepseek-r1'],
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

    // 2. Provider configs are org-level: every admin of the org sees the same catalog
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
    expect(listBRes.json().providers).toHaveLength(1);

    // 3. An admin of ANOTHER org cannot access, update, list models, test, or delete it
    const outsider = await signUpUser(app, {
      orgName: 'Other Org',
      displayName: 'Outsider Admin',
      email: 'outsider@other.example',
      password: 'Password123!',
    });
    for (const req of [
      { method: 'PATCH' as const, url: `/api/v1/integrations/llm/providers/${cfgId}`, payload: { displayName: 'Hijacked' } },
      { method: 'GET' as const, url: `/api/v1/integrations/llm/providers/${cfgId}/models` },
      { method: 'POST' as const, url: `/api/v1/integrations/llm/providers/${cfgId}/test` },
      { method: 'DELETE' as const, url: `/api/v1/integrations/llm/providers/${cfgId}` },
    ]) {
      const blocked = await app.inject({
        ...req,
        headers: { Authorization: `Bearer ${outsider.token}` },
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
      models: ['gpt-4o', 'deepseek-r1', 'qwen2.5-coder:32b'],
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

    // 5. A worker's allowed selection resolves to that model with its effort
    const resolvedGateway = await container.services.llmProvider.resolveWorkerModel(
      orgId,
      encodeRuntimeBindingRef({
        model: { providerConfigId: cfgId, modelId: 'deepseek-r1', effort: 'high' },
        skillPacks: [],
      }),
    );
    expect(resolvedGateway.model.modelId).toBe('deepseek-r1');
    expect(resolvedGateway.callSettings).toEqual({ reasoning: 'high' });

    const dynamicBedrock = createDynamicLanguageModel({
      provider: 'bedrock',
      modelId: 'us.anthropic.claude-sonnet-4-5-20250929-v1:0',
      awsRegion: 'us-east-1',
      apiKey: 'bedrock-bearer-test',
    });
    expect(dynamicBedrock.modelId).toBe('us.anthropic.claude-sonnet-4-5-20250929-v1:0');

    // Admin B adds an Anthropic config as the new default; the default stays unique per org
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
    const configs = await container.repositories.llmProviders.listByOrg(orgId);
    expect(configs.filter((cfg) => cfg.isDefault).map((cfg) => cfg.displayName)).toEqual([
      'Personal Claude',
    ]);
    const orgSecrets = await container.services.llmProvider.collectOrgSecrets(orgId);
    expect(orgSecrets).toEqual(expect.arrayContaining([rawGatewayKey, rawAnthropicKey]));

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
    // Only what the admin allowed — never the curated list.
    expect(providerEntry.models).toEqual(['gpt-4.1']);
    expect(providerEntry).not.toHaveProperty('apiKeyHint');
    expect(providerEntry).not.toHaveProperty('encryptedApiKey');
    expect(providerEntry).not.toHaveProperty('baseUrl');
    expect(providerEntry).not.toHaveProperty('hasApiKey');

    await app.close();
  });

  it('resolves worker models only from the admin-allowed catalog and fails closed otherwise', async () => {
    const { app, container } = buildApp({ dbPath: ':memory:' });
    const llm = container.services.llmProvider;

    const orgA = await signUpUser(app, {
      orgName: 'Org Alpha',
      displayName: 'Alpha Admin',
      email: 'alpha@example.com',
      password: 'Password123!',
    });
    const orgB = await signUpUser(app, {
      orgName: 'Org Beta',
      displayName: 'Beta Admin',
      email: 'beta@example.com',
      password: 'Password123!',
    });
    const orgAId = orgA.session.organization.id;
    const orgBId = orgB.session.organization.id;
    const ctxA = { orgId: orgAId, actorId: orgA.session.principal.id, correlationId: 'c1' };

    // No selection and no org default -> no silent env fallback.
    await expect(
      llm.resolveWorkerModel(orgAId, encodeRuntimeBindingRef({ skillPacks: [] })),
    ).rejects.toThrow(ValidationError);

    const gateway = await llm.createConfig(ctxA, {
      displayName: 'Worker Gateway',
      provider: 'openai_compatible',
      baseUrl: 'https://gw.alpha.internal/v1',
      apiKey: 'sk-alpha-worker-1234',
      defaultModel: 'qwen2.5-coder:32b',
      allowedModels: ['qwen2.5-coder:32b', 'deepseek-chat'],
      isDefault: false,
    });
    const pick = (modelId: string) =>
      encodeRuntimeBindingRef({
        model: { providerConfigId: gateway.provider.id, modelId, effort: 'low' },
        skillPacks: ['owasp-deep'],
      });

    const resolved = await llm.resolveWorkerModel(orgAId, pick('deepseek-chat'));
    expect(resolved.model.modelId).toBe('deepseek-chat');
    expect(resolved.effort).toBe('low');

    // A model the admin never allowed is rejected, even if the provider serves it.
    await expect(llm.resolveWorkerModel(orgAId, pick('gpt-4o'))).rejects.toThrow(ValidationError);
    await expect(
      llm.assertSelectableModel(orgAId, { providerConfigId: gateway.provider.id, modelId: 'gpt-4o' }),
    ).rejects.toThrow(ValidationError);

    // Another org can never use Org A's config.
    await expect(llm.resolveWorkerModel(orgBId, pick('deepseek-chat'))).rejects.toThrow(ValidationError);

    // Removing a model from the allowed list makes existing selections fail closed.
    await llm.updateConfig(ctxA, gateway.provider.id, { allowedModels: ['qwen2.5-coder:32b'] });
    await expect(llm.resolveWorkerModel(orgAId, pick('deepseek-chat'))).rejects.toThrow(ValidationError);

    // A default outside the allowed list is rejected.
    await expect(
      llm.updateConfig(ctxA, gateway.provider.id, { defaultModel: 'not-allowed' }),
    ).rejects.toThrow(ValidationError);

    // No selection (and legacy tier-only refs) -> org default provider's default model.
    await llm.createConfig(ctxA, {
      displayName: 'Org Default Bedrock',
      provider: 'bedrock',
      awsRegion: 'us-east-1',
      apiKey: 'bedrock-default-secret',
      defaultModel: 'us.anthropic.claude-sonnet-4-5-20250929-v1:0',
      allowedModels: [],
      isDefault: true,
    });
    const legacy = await llm.resolveWorkerModel(
      orgAId,
      JSON.stringify({ tier: 'fast', skillPacks: [] }),
    );
    expect(legacy.model.modelId).toBe('us.anthropic.claude-sonnet-4-5-20250929-v1:0');
    expect(legacy.callSettings).toEqual({});

    const secrets = await llm.collectOrgSecrets(orgAId);
    expect(secrets).toEqual(expect.arrayContaining(['sk-alpha-worker-1234', 'bedrock-default-secret']));

    await app.close();
  });

  it('seeds a Bedrock provider with its region inference profiles and keeps the default inside them', async () => {
    const { app, container } = buildApp({ dbPath: ':memory:' });
    const llm = container.services.llmProvider;
    const admin = await signUpUser(app, {
      orgName: 'Org Bedrock',
      displayName: 'Bedrock Admin',
      email: 'bedrock@example.com',
      password: 'Password123!',
    });
    const ctx = {
      orgId: admin.session.organization.id,
      actorId: admin.session.principal.id,
      correlationId: 'c-bedrock',
    };
    const regionIds = bedrockProfilesForRegion('ap-southeast-1').map((profile) => profile.id);
    expect(regionIds.length).toBeGreaterThan(0);

    const created = await llm.createConfig(ctx, {
      displayName: 'Bedrock Singapore',
      provider: 'bedrock',
      awsRegion: 'ap-southeast-1',
      apiKey: 'bedrock-short-term-key',
      defaultModel: 'global.amazon.nova-2-lite-v1:0',
      allowedModels: [],
      isDefault: true,
    });
    expect(created.provider.allowedModels).toEqual(regionIds);
    expect(created.provider.defaultModel).toBe('global.amazon.nova-2-lite-v1:0');

    const listed = await llm.listModels(ctx, created.provider.id);
    expect(listed.models).toEqual(regionIds);

    // A model the region cannot call is rejected rather than silently allowed.
    await expect(
      llm.createConfig(ctx, {
        displayName: 'Bad default',
        provider: 'bedrock',
        awsRegion: 'ap-southeast-1',
        defaultModel: 'us.anthropic.claude-sonnet-4-5-20250929-v1:0',
        allowedModels: [],
        isDefault: false,
      }),
    ).rejects.toThrow(ValidationError);

    // Rotating the short-term key keeps the model catalog untouched.
    const rotated = await llm.updateConfig(ctx, created.provider.id, { apiKey: 'bedrock-next-key' });
    expect(rotated.provider.allowedModels).toEqual(regionIds);
    expect(rotated.provider.apiKeyHint).toBe(maskSecretHint('bedrock-next-key'));

    await app.close();
  });

  it('tests a Bedrock provider with a real model request and surfaces provider errors', async () => {
    let calls = 0;
    let failWith: Error | null = null;
    const probes: string[] = [];
    const { app, container } = buildApp({ dbPath: ':memory:' });
    const admin = await signUpUser(app, {
      orgName: 'Org Probe',
      displayName: 'Probe Admin',
      email: 'probe@example.com',
      password: 'Password123!',
    });
    const ctx = {
      orgId: admin.session.organization.id,
      actorId: admin.session.principal.id,
      correlationId: 'c-probe',
    };
    const created = await container.services.llmProvider.createConfig(ctx, {
      displayName: 'Probe Bedrock',
      provider: 'bedrock',
      awsRegion: 'ap-southeast-1',
      apiKey: 'expired-key',
      defaultModel: 'global.amazon.nova-2-lite-v1:0',
      allowedModels: [],
      isDefault: true,
    });
    const { createLlmProviderService } = await import('./llmProvider.service');
    const svc = createLlmProviderService({
      dbClient: container.dbClient,
      repo: container.repositories.llmProviders,
      auditRepo: container.repositories.audits,
      vaultCrypto: container.security.vaultCrypto,
      tokenGenerator: container.security.tokenGenerator,
      clock: container.security.clock,
      probeModel: async (model) => {
        calls += 1;
        probes.push(model.modelId);
        if (failWith) throw failWith;
      },
    });
    const ok = await svc.testConnection(ctx, created.provider.id);
    expect(ok.ok).toBe(true);
    expect(probes).toEqual(['global.amazon.nova-2-lite-v1:0']);

    failWith = new Error('The security token included in the request is expired');
    const bad = await svc.testConnection(ctx, created.provider.id);
    expect(bad).toMatchObject({ ok: false, message: failWith.message });
    expect(calls).toBe(2);

    // Bedrock rejections often arrive as an APICallError with an empty message; the status and
    // provider body must still reach the admin instead of a blank result.
    failWith = new APICallError({
      message: '',
      url: 'https://bedrock-runtime.ap-southeast-1.amazonaws.com/model/x/converse',
      requestBodyValues: {},
      statusCode: 403,
      responseBody: '{"message":"Bearer Token has expired"}',
    });
    const blank = await svc.testConnection(ctx, created.provider.id);
    expect(blank.ok).toBe(false);
    expect(blank.message).toContain('403');
    expect(blank.message).toContain('Bearer Token has expired');
    await app.close();
  });

  it('maps effort to Bedrock reasoningConfig and to the generic reasoning setting elsewhere', () => {
    expect(buildModelCallSettings('bedrock', 'high')).toEqual({
      providerOptions: { bedrock: { reasoningConfig: { maxReasoningEffort: 'high' } } },
    });
    expect(buildModelCallSettings('anthropic', 'max')).toEqual({ reasoning: 'max' });
    expect(buildModelCallSettings('openai', undefined)).toEqual({});
  });
});
