import {
  goesTo,
  modelIsHere,
  rememberClient,
  rememberModelHere,
  rememberedClient,
} from './mcp-client-choice';

describe('mcp-client-choice', () => {
  beforeEach(() => localStorage.clear());

  it('names who gets what the agent reads', () => {
    for (const id of ['claude', 'claude-desktop', 'claude-code'] as const) {
      expect(goesTo(id, false).params).toEqual({ who: 'Anthropic' });
    }
    expect(goesTo('chatgpt', false).params).toEqual({ who: 'OpenAI' });
    expect(goesTo('cursor', false)).toEqual({
      key: 'mcpClient.goes.chosen',
      params: { program: 'Cursor' },
    });
  });

  it('says that it stays in the network only after somebody said so', () => {
    expect(goesTo('goose', false).key).toBe('mcpClient.goes.unknown');
    expect(goesTo('goose', true).key).toBe('mcpClient.goes.stays');
    expect(goesTo('json', true).key).toBe('mcpClient.goes.stays');
    // It holds for one's own model, never for a provider's.
    expect(goesTo('claude', true).key).toBe('mcpClient.goes.to');
  });

  it('keeps both for each server', () => {
    rememberClient('claims', 'goose');
    rememberModelHere('claims', true);
    expect(rememberedClient('claims')).toBe('goose');
    expect(modelIsHere('claims')).toBe(true);
    expect(modelIsHere('orders')).toBe(false);
    rememberModelHere('claims', false);
    expect(modelIsHere('claims')).toBe(false);
  });
});
