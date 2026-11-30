import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { OnboardRepositoryModal } from './OnboardRepositoryModal';

describe('Repository pipeline concise copy (#35)', () => {
  it('keeps the pipeline editor without redundant stack and storage explanations', () => {
    const html = renderToStaticMarkup(createElement(OnboardRepositoryModal, {
      open: true,
      onClose: () => undefined,
    }));
    const text = html.replace(/<[^>]+>/g, '');

    expect(text).not.toContain('Auto-Detect Stack');
    expect(text).not.toContain('Polyglot CI/CD');
    expect(text).not.toContain('Stored in AntFlow Control Plane');
    expect(text).not.toContain('Supports single-stack or polyglot repos');
    expect(text).toContain('Build &amp; Run Pipeline (`pipeline.yaml`)');
    expect(html).toContain('aria-label="Pipeline YAML configuration"');
    expect(html).toContain('language: auto');
    expect(html).toContain('aria-label="Sandbox .env variables"');
    expect(text).toContain('AES-256-GCM Vaulted · Secret-Blind');
    expect(html).toContain('id="cicd-repo-url"');
    expect(html).toContain('id="cicd-branch"');
  });
});
