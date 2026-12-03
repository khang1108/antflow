import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { EnvironmentProposalView } from '@/features/repositories/onboarding/EnvironmentProposalPanel';
import { formatAllowScriptsNotice } from '@/features/repositories/onboarding/environmentDiff';
import {
  applyProposalDraft,
  getEnvironmentProposalStatusLabel,
} from '@/features/repositories/onboarding/useEnvironmentProposal';
import {
  createSecurityApi,
  type EnvironmentProposalStateDto,
} from '@/shared/api/securityApi';
import { createMockHttpClient } from '@/shared/api/testing/mockHttpClient';

function makeProposal(
  overrides: Partial<EnvironmentProposalStateDto> = {},
): EnvironmentProposalStateDto {
  return {
    status: 'ready',
    startedAt: '2026-12-03T00:00:00.000Z',
    finishedAt: '2026-12-03T00:01:00.000Z',
    triesUsed: 1,
    plan: {
      baseImage: 'node:22-alpine',
      install: ['npm ci --ignore-scripts'],
      run: { command: 'npm start', port: 3000, healthcheck: '/health' },
      env: [
        { name: 'PORT', value: '3000' },
        { name: 'NODE_ENV', value: 'sandbox' },
        { name: 'DATABASE_URL', from: 'sidecar' },
        { name: 'STRIPE_KEY' },
        { name: 'EXISTING_KEY', value: 'ignored' },
      ],
      services: [{ kind: 'postgres' }],
      allowScripts: ['bcrypt', 'sharp'],
    },
    proposedPipelineYaml: 'version: 1\nservices:\n  - kind: postgres\nrun:\n  port: 3000\n',
    missingEnvKeys: ['STRIPE_KEY'],
    lastStage: null,
    lastLog: null,
    appliedAt: null,
    ...overrides,
  };
}

describe('EnvironmentProposalPanel & API', () => {
  it('routes getEnvironmentProposal and rerunEnvironmentAgent through securityApi', async () => {
    const mock = createMockHttpClient();
    const api = createSecurityApi(mock);

    mock.get.mockResolvedValueOnce({ targetId: 'tgt', proposal: null, savedPipelineYaml: '', savedEnvKeys: [] });
    await api.getEnvironmentProposal('tgt');
    expect(mock.get).toHaveBeenCalledWith('/security/targets/tgt/environment-proposal');

    mock.post.mockResolvedValueOnce({ targetId: 'tgt', queued: true, proposal: makeProposal({ status: 'running' }) });
    await api.rerunEnvironmentAgent('tgt');
    expect(mock.post).toHaveBeenCalledWith('/security/targets/tgt/environment-agent', {});
  });

  it('applyProposalDraft stages YAML + non-secret literals without overwriting user envText', () => {
    const proposal = makeProposal();
    const setPipelineYaml = vi.fn();
    const setYamlTouched = vi.fn();
    const setEnvText = vi.fn();

    const first = applyProposalDraft({
      proposal,
      existingEnvKeys: ['EXISTING_KEY'],
      envText: '   ',
      setPipelineYaml,
      setYamlTouched,
      setEnvText,
    });

    expect(first).toEqual({ stagedYaml: true, stagedEnv: true, missingEnvKeys: ['STRIPE_KEY'] });
    expect(setPipelineYaml).toHaveBeenCalledWith(proposal.proposedPipelineYaml);
    expect(setYamlTouched).toHaveBeenCalledWith(true);
    expect(setEnvText).toHaveBeenCalledWith('PORT=3000\nNODE_ENV=sandbox');

    const setEnvTextPreserved = vi.fn();
    const second = applyProposalDraft({
      proposal,
      existingEnvKeys: ['EXISTING_KEY'],
      envText: 'CUSTOM_SECRET=user-entered',
      setPipelineYaml: vi.fn(),
      setYamlTouched: vi.fn(),
      setEnvText: setEnvTextPreserved,
    });

    expect(second).toEqual({ stagedYaml: true, stagedEnv: false, missingEnvKeys: ['STRIPE_KEY'] });
    expect(setEnvTextPreserved).not.toHaveBeenCalled();
  });

  it('renders status labels, allowScripts notice, diff, and sanitized failure logs', () => {
    expect(getEnvironmentProposalStatusLabel('running')).toBe('Setting up environment…');
    expect(getEnvironmentProposalStatusLabel('ready')).toBe('Environment ready to review');
    expect(getEnvironmentProposalStatusLabel('failed')).toBe('Environment needs a human');
    expect(getEnvironmentProposalStatusLabel('applied')).toBe('Proposed environment saved');

    const readyHtml = renderToStaticMarkup(
      createElement(EnvironmentProposalView, {
        proposal: makeProposal(),
        savedPipelineYaml: 'version: 1\nrun:\n  port: 8080\n',
        loading: false,
        error: null,
        canRerun: true,
        rerunning: false,
        isProposedActive: true,
        onApplyProposed: () => undefined,
        onKeepSaved: () => undefined,
        onRerun: () => undefined,
      }),
    );
    const readyText = readyHtml.replace(/<[^>]+>/g, '');

    expect(readyText).toContain('Environment ready to review');
    expect(readyText).toContain('Keep saved');
    expect(readyText).toContain('Re-run setup');
    expect(readyHtml).toContain('data-testid="rerun-env-setup"');
    expect(readyText).toContain(formatAllowScriptsNotice(['bcrypt', 'sharp']) ?? '');
    expect(readyText).toContain('Needs human value: STRIPE_KEY');
    expect(readyText).toContain('Not applied until you press Save Pipeline &amp; Sync.');
    expect(readyText).toContain('+ services:');
    expect(readyText).toContain('-   port: 8080');

    const toggleHtml = renderToStaticMarkup(
      createElement(EnvironmentProposalView, {
        proposal: makeProposal(),
        savedPipelineYaml: 'version: 1\n',
        loading: false,
        error: null,
        canRerun: false,
        rerunning: false,
        isProposedActive: false,
        onApplyProposed: () => undefined,
        onKeepSaved: () => undefined,
        onRerun: () => undefined,
      }),
    );
    expect(toggleHtml).toContain('Apply proposed');

    const runningHtml = renderToStaticMarkup(
      createElement(EnvironmentProposalView, {
        proposal: makeProposal({ status: 'running', proposedPipelineYaml: null, plan: null }),
        savedPipelineYaml: '',
        loading: false,
        error: null,
        canRerun: true,
        rerunning: false,
        isProposedActive: false,
        onApplyProposed: () => undefined,
        onKeepSaved: () => undefined,
        onRerun: () => undefined,
      }),
    );
    expect(runningHtml).toContain('Setting up environment…');

    const failedHtml = renderToStaticMarkup(
      createElement(EnvironmentProposalView, {
        proposal: makeProposal({
          status: 'failed',
          lastStage: 'boot',
          lastLog: '\u001b[31mError: ECONNREFUSED 127.0.0.1:5432\u001b[0m',
          proposedPipelineYaml: null,
          plan: null,
        }),
        savedPipelineYaml: '',
        loading: false,
        error: null,
        canRerun: true,
        rerunning: false,
        isProposedActive: false,
        onApplyProposed: () => undefined,
        onKeepSaved: () => undefined,
        onRerun: () => undefined,
      }),
    );
    expect(failedHtml).toContain('Environment needs a human');
    expect(failedHtml).toContain('stage: boot');
    expect(failedHtml).toContain('Error: ECONNREFUSED 127.0.0.1:5432');
    expect(failedHtml).not.toContain('\u001b[31m');

    const appliedHtml = renderToStaticMarkup(
      createElement(EnvironmentProposalView, {
        proposal: makeProposal({ status: 'applied', appliedAt: '2026-12-03T00:02:00.000Z' }),
        savedPipelineYaml: '',
        loading: false,
        error: null,
        canRerun: true,
        rerunning: false,
        isProposedActive: false,
        onApplyProposed: () => undefined,
        onKeepSaved: () => undefined,
        onRerun: () => undefined,
      }),
    );
    expect(appliedHtml).toContain('Proposed environment saved');
  });
});
