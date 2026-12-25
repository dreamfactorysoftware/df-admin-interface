import { explainProviderFailure } from './provider-failure';

describe('explainProviderFailure', () => {
  it('names an unreachable provider and keeps the original under detail', () => {
    const raw = 'ollama: cURL error 7: Failed to connect to 127.0.0.1';
    const { text, detail } = explainProviderFailure(raw);
    expect(text).toContain('did not answer');
    expect(detail).toBe(raw);
  });

  it('names a refused key', () => {
    expect(explainProviderFailure('Invalid API key').text).toContain('API key');
    expect(explainProviderFailure('HTTP 401').text).toContain('API key');
  });

  it('passes other messages through, without repeating them', () => {
    expect(explainProviderFailure('Model is loading.')).toEqual({
      text: 'Model is loading.',
      detail: null,
    });
    expect(explainProviderFailure(undefined).text).not.toBe('');
  });
});
