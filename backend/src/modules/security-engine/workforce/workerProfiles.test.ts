import { describe, expect, it } from 'vitest';
import { createWorkerSchema } from '../../workers/workers.schemas';
import { SKILL_PACK_IDS } from '../skills/index';
import {
  CORE_WORKER_PROFILES,
  CUSTOM_WORKER_TEMPLATES,
  compileSystemPrompt,
  decodeRuntimeBindingRef,
  encodeRuntimeBindingRef,
} from './workerProfiles';

function requireCoreProfile(slug: (typeof CORE_WORKER_PROFILES)[number]['slug']) {
  const profile = CORE_WORKER_PROFILES.find((candidate) => candidate.slug === slug);
  if (!profile) throw new Error(`Missing core worker profile '${slug}'`);
  return profile;
}

describe('workerProfiles', () => {
  it('defines the 8 Built-in Core Workers (4 v4.2 pipeline roles + 4 v5.0 roles) with unique slugs', () => {
    expect(CORE_WORKER_PROFILES).toHaveLength(8);
    const slugs = new Set(CORE_WORKER_PROFILES.map((profile) => profile.slug));
    expect(slugs.size).toBe(8);
    const roleTitles = new Set(CORE_WORKER_PROFILES.map((profile) => profile.roleTitle));
    expect(roleTitles.size).toBe(8);
  });

  it('keeps Red Team Operator unable to write worktrees or apply patches', () => {
    const red = requireCoreProfile('red-team-verifier');
    expect(red.displayName).toBe('Red Team Operator');
    const byAction = new Map(red.capabilities.map((c) => [c.actionScope, c.effect]));
    expect(byAction.get('workspace:worktree:write')).toBe('deny');
    expect(byAction.get('governance:patch:apply')).toBe('deny');
    expect(red.jd.capabilities).not.toContain('workspace:worktree:write');
  });

  it('only grants Core Workers skill packs that actually exist', () => {
    for (const profile of CORE_WORKER_PROFILES) {
      for (const packId of profile.skillPacks) {
        expect(SKILL_PACK_IDS).toContain(packId);
      }
    }
  });

  it('never grants a Core Worker an "allow" effect on an approval-ceiling action', () => {
    const ceilingActions = new Set(['scm:branch:push', 'scm:pr:create', 'governance:patch:apply']);
    for (const profile of CORE_WORKER_PROFILES) {
      for (const capability of profile.capabilities) {
        if (ceilingActions.has(capability.actionScope)) {
          expect(capability.effect).not.toBe('allow');
        }
      }
    }
  });

  it('gives the Security Gatekeeper require_approval on governance:patch:apply and zero scm:* capabilities', () => {
    const gatekeeper = CORE_WORKER_PROFILES.find((profile) => profile.slug === 'security-gatekeeper');
    expect(gatekeeper).toBeDefined();
    const byAction = new Map(gatekeeper?.capabilities.map((c) => [c.actionScope, c.effect]));
    expect(byAction.get('governance:patch:apply')).toBe('require_approval');
    expect(byAction.get('governance:approval:request')).toBe('allow');
    expect(gatekeeper?.capabilities.some((c) => c.actionScope.startsWith('scm:'))).toBe(false);
  });

  it('defines exactly 3 Custom Worker templates with unique ids', () => {
    expect(CUSTOM_WORKER_TEMPLATES).toHaveLength(3);
    const ids = new Set(CUSTOM_WORKER_TEMPLATES.map((template) => template.id));
    expect(ids.size).toBe(3);
  });

  it('produces templates that already satisfy createWorkerSchema once an accountableHumanId is added', () => {
    for (const template of CUSTOM_WORKER_TEMPLATES) {
      const { id, ...candidate } = template;
      expect(id.length).toBeGreaterThan(0);
      const parsed = createWorkerSchema.safeParse({
        ...candidate,
        accountableHumanId: 'human_demo_1',
      });
      expect(parsed.success).toBe(true);
    }
  });

  it('round-trips runtimeBindingRef through encode/decode including a model selection', () => {
    const encoded = encodeRuntimeBindingRef({ skillPacks: ['owasp-deep'] });
    expect(encoded.length).toBeLessThanOrEqual(120);
    expect(decodeRuntimeBindingRef(encoded)).toEqual({ skillPacks: ['owasp-deep'] });

    const withModel = encodeRuntimeBindingRef({
      model: { providerConfigId: 'llmcfg_123', modelId: 'deepseek-chat', effort: 'medium' },
      skillPacks: ['fintech-superapp-tt77'],
    });
    expect(decodeRuntimeBindingRef(withModel)).toEqual({
      model: { providerConfigId: 'llmcfg_123', modelId: 'deepseek-chat', effort: 'medium' },
      skillPacks: ['fintech-superapp-tt77'],
    });
  });

  it('returns null for a malformed or absent runtimeBindingRef and ignores legacy tier fields', () => {
    expect(decodeRuntimeBindingRef(null)).toBeNull();
    expect(decodeRuntimeBindingRef(undefined)).toBeNull();
    expect(decodeRuntimeBindingRef('not json')).toBeNull();
    expect(
      decodeRuntimeBindingRef(
        JSON.stringify({ model: { providerConfigId: 'x', modelId: 'y', effort: 'turbo' }, skillPacks: [] }),
      ),
    ).toBeNull();
    expect(decodeRuntimeBindingRef(JSON.stringify({ tier: 'strong', skillPacks: [] }))).toEqual({
      skillPacks: [],
    });
  });

  it('compiles a system prompt including mission, responsibilities and skill pack content', () => {
    const profile = requireCoreProfile('recon-threat-modeler');
    const prompt = compileSystemPrompt({
      displayName: profile.displayName,
      roleTitle: profile.roleTitle,
      jd: profile.jd,
      runtimeBindingRef: encodeRuntimeBindingRef({ skillPacks: profile.skillPacks }),
    });
    expect(prompt).toContain(profile.jd.mission);
    expect(prompt).toContain(profile.displayName);
    expect(prompt).toContain('Skill Pack: owasp-deep');
  });

  it('compiles a system prompt with no runtimeBindingRef at all', () => {
    const profile = requireCoreProfile('recon-threat-modeler');
    const prompt = compileSystemPrompt({
      displayName: profile.displayName,
      roleTitle: profile.roleTitle,
      jd: profile.jd,
      runtimeBindingRef: null,
    });
    expect(prompt).toContain(profile.jd.mission);
    expect(prompt).not.toContain('Skill Pack:');
  });

  it('throws a ValidationError on a malformed runtimeBindingRef', () => {
    const profile = requireCoreProfile('recon-threat-modeler');
    expect(() =>
      compileSystemPrompt({
        displayName: profile.displayName,
        roleTitle: profile.roleTitle,
        jd: profile.jd,
        runtimeBindingRef: 'not json',
      }),
    ).toThrow();
  });
});
