

import { describe, expect, it } from 'vitest';

import {
  buildStarterPipelineYaml,
  formatEcosystemLabel,
  formatTargetStackSummary,
  validatePipelineYamlBasic
} from '@/features/repositories/repositories.utils';

describe('repositories.utils & CI/CD pipeline contracts', () => {

  it('generates unified polyglot-ready starter CI/CD YAML templates and formats multi-ecosystem labels', () => {
    const starterYaml = buildStarterPipelineYaml('MoPay Checkout');
    expect(starterYaml).toContain('name: "MoPay Checkout"');
    expect(starterYaml).toContain('language: auto');
    expect(starterYaml).toContain('# image: antflow-sandbox:latest');
    expect(validatePipelineYamlBasic(starterYaml)).toBeNull();

    expect(formatEcosystemLabel('go')).toBe('Go');
    expect(formatEcosystemLabel('rust')).toBe('Rust');
    expect(formatTargetStackSummary('node_ts', ['node_ts', 'python'])).toBe(
      'Node.js / TS + Python',
    );
    expect(formatTargetStackSummary('other', ['go'])).toBe('Go');

    expect(validatePipelineYamlBasic('')).toMatch(/required/i);
    expect(validatePipelineYamlBasic('version: 1\n\tbad: tab\n')).toMatch(/spaces instead of tabs/i);
    expect(validatePipelineYamlBasic('version: 1\nservice:\n  name: X\n')).toMatch(/run:/);
  });
});
