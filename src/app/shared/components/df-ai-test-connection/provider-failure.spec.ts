import { explainProviderFailure } from './provider-failure';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const EN = require('src/assets/i18n/en.json');
const words = (key: string): string =>
  key.split('.').reduce((at, part) => at[part], EN) as unknown as string;
const explain = (message: string | undefined) =>
  explainProviderFailure(message, words);

describe('explainProviderFailure', () => {
  it('names an unreachable provider and keeps the original under detail', () => {
    const raw = 'ollama: cURL error 7: Failed to connect to 127.0.0.1';
    const { text, detail } = explain(raw);
    expect(text).toContain('did not answer');
    expect(detail).toBe(raw);
  });

  it('names a refused key', () => {
    expect(explain('Invalid API key').text).toContain('API key');
    expect(explain('HTTP 401').text).toContain('API key');
  });

  it('passes other messages through, without repeating them', () => {
    expect(explain('Model is loading.')).toEqual({
      text: 'Model is loading.',
      detail: null,
    });
    expect(explain(undefined).text).not.toBe('');
  });
});
