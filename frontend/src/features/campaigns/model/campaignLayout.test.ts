import { describe, expect, it } from 'vitest';

// Use Vite's raw-source loader; the browser project deliberately does not include Node fs types.
const rawSources = import.meta.glob<string>('../**/*.{ts,tsx,css}', {
  query: '?raw', import: 'default', eager: true,
});
// Vite canonicalizes files in the importing directory to './', including this model folder.
const sources = Object.fromEntries(Object.entries(rawSources).map(([path, source]) => [
  path.startsWith('./') ? `../model/${path.slice(2)}` : path, source,
]));
const productionFiles = (folder: string) => Object.entries(sources)
  .filter(([path]) => path.startsWith(`../${folder}/`) && /\.tsx?$/.test(path) && !path.endsWith('.test.ts'));

describe('CAMP-layout feature organization', () => {
  it('keeps feature modules and styles out of the flat root', () => {
    const allowedRootFiles = new Set([
      '../CampaignDetail.tsx',
      '../CampaignsPage.tsx',
      '../PlaybooksPage.tsx',
      '../useEngineerRole.ts',
    ]);
    expect(
      Object.keys(sources).filter((path) => /^\.\.\/[^/]+\.(tsx?|css)$/.test(path) && !allowedRootFiles.has(path)),
    ).toEqual([]);
    for (const folder of ['model', 'data', 'components', 'styles']) {
      expect(Object.keys(sources).some((path) => path.startsWith(`../${folder}/`)), folder).toBe(true);
    }
  });

  it('keeps the pure model layer independent of UI and demo producers', () => {
    expect(productionFiles('model').length).toBeGreaterThan(0);
    for (const [path, source] of productionFiles('model')) {
      expect(source, path).not.toMatch(/from ['"](?:\.\.\/(?:data|components)|@\/features\/campaigns\/(?:data|components))/);
    }
  });

  it('does not let rendering import raw Campaign fixture arrays', () => {
    expect(productionFiles('components').length).toBeGreaterThan(0);
    for (const [path, source] of productionFiles('components')) {
      expect(source, path).not.toMatch(/from ['"].*\/campaign(?:Demo|InvestigationDemo|ExecutionDemo)['"]/);
    }
  });
});
