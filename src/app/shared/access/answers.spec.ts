import { answerLines, answerRows, answersOf, meaningOf } from './answers';

describe('Status codes of refused calls', () => {
  const t = (key: string) => key.split('.').pop() ?? '';

  it('follow what the server is set to', () => {
    expect(answersOf('classic')).toMatchObject({
      wrongKey: 400,
      notAllowed: 401,
    });
    expect(answersOf('standard')).toMatchObject({
      wrongKey: 401,
      notAllowed: 403,
    });
    const codes = (rows: Array<[number, string]>) => rows.map(([code]) => code);
    expect(codes(answerRows(true, 'classic'))).toEqual([400, 401, 403, 429]);
    expect(codes(answerRows(false, 'standard'))).toEqual([400, 401, 403]);
  });

  it('say why, as far as the number can', () => {
    expect(meaningOf(400, 'none', 'classic')).toBe('none');
    expect(meaningOf(400, 'wrong', 'classic')).toBe('wrong');
    expect(meaningOf(401, 'key', 'classic')).toBe('role');
    expect(meaningOf(403, 'off', 'classic')).toBe('off');
    expect(meaningOf(401, 'none', 'standard')).toBe('none');
    expect(meaningOf(429, 'key', 'classic')).toBe('limited');
    // Any other mistake in a call has this number, too.
    expect(meaningOf(400, 'key', 'classic')).toBeNull();
    expect(meaningOf(200, 'key', 'classic')).toBeNull();
  });

  it('are compared with other APIs only where they differ', () => {
    expect(answerLines(false, t, 'classic').at(-1)).toContain('differ');
    expect(answerLines(false, t, 'standard').join()).not.toContain('differ');
  });
});
