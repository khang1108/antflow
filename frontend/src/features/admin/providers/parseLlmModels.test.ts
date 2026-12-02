import { describe, expect, it } from 'vitest';
import { parseLlmModels } from './parseLlmModels';

describe('parseLlmModels', () => {
  it('keeps the first selected model as default while removing duplicates', () => {
    expect(parseLlmModels('model-b model-a model-b')).toEqual(['model-b', 'model-a']);
  });

  it('accepts newline, tab and space-separated entries', () => {
    expect(parseLlmModels(' \n model-a\tmodel-b \n\nmodel-c ')).toEqual([
      'model-a',
      'model-b',
      'model-c',
    ]);
  });

  it('leaves an empty list available for the existing provider fallback', () => {
    expect(parseLlmModels(' \n\t ')).toEqual([]);
  });
});
