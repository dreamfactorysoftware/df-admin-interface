import {
  Item,
  choicesOf,
  dayOf,
  lookOf,
  openQuestion,
  restOf,
  sendAnswers,
  todayOf,
} from './question';

const item = (over: Partial<Item> = {}): Item => ({
  item: 1,
  caller: 'App',
  callers: ['App'],
  kind: 'date_of_birth',
  columns: [{ table: 'people', column: 'born' }],
  today: 'covered',
  ask: 'real',
  answers: [
    { answer: 'real', example: '2024-03-14' },
    { answer: 'format:year_month', example: '2024-03' },
    { answer: 'format:redact', example: '••••' },
    { answer: 'format:token', example: 'DOB_62ae4855' },
    { answer: 'covered', example: '2024-••-••' },
  ],
  calls_7_days: 0,
  ...over,
});

describe('A question by a link', () => {
  const before = window.fetch;
  const ask = jest.fn();
  beforeEach(() => {
    ask.mockReset();
    window.fetch = ask;
  });
  afterEach(() => (window.fetch = before));
  const refused = (status: number, context: unknown = {}, wait?: string) =>
    ask.mockResolvedValueOnce({
      ok: false,
      status,
      headers: { get: () => wait ?? null },
      json: () => Promise.resolve({ error: { context } }),
    });

  it('offers no two ways to cover all of it', () => {
    const answers = choicesOf(item()).map(({ answer }) => answer);
    expect(answers[0]).toBe('real');
    expect(answers).toContain('format:year_month');
    expect(answers).toContain('covered');
    expect(answers).not.toContain('format:token');
  });

  it('knows how it arrives today, also as a part', () => {
    expect(todayOf(item())?.example).toBe('2024-••-••');
    expect(todayOf(item({ today: 'format:year_month' }))?.example).toBe(
      '2024-03'
    );
    expect(todayOf(item({ today: 'held' }))).toBeNull();
    expect(restOf(item())).toBe('year');
    expect(lookOf('••••').bar).toBeGreaterThan(0);
    expect(lookOf('2024-03')).toEqual({ bar: 0, text: '2024-03' });
  });

  it('reads a day as that day in every zone', () => {
    expect(dayOf('2027-01-04').getDate()).toBe(4);
  });

  it('keeps the token out of the address, and sends no session', async () => {
    ask.mockResolvedValueOnce({ ok: true, json: async () => ({ for: 'A' }) });
    expect(await openQuestion('T0ken')).toEqual({ for: 'A' });
    const [url, sent] = ask.mock.calls[0];
    expect(url).not.toContain('T0ken');
    expect(JSON.parse(sent.body)).toEqual({ token: 'T0ken' });
    expect(sent.credentials).toBe('omit');
  });

  it('says why there is no question', async () => {
    refused(410, { code: 'answered', by: 'Ada', at: '2026-12-28T09:00:00Z' });
    expect(await openQuestion('t')).toMatchObject({
      why: 'answered',
      by: 'Ada',
    });
    refused(410, { code: 'expired' });
    expect(await openQuestion('t')).toMatchObject({ why: 'expired' });
    refused(404);
    expect(await openQuestion('t')).toEqual({ why: 'none' });
    refused(409, { code: 'changed' });
    expect(await sendAnswers('t', [])).toEqual({ why: 'changed' });
    refused(429, {}, '30');
    expect(await openQuestion('t')).toEqual({ why: 'wait', seconds: 30 });
    ask.mockRejectedValueOnce(new TypeError('offline'));
    expect(await openQuestion('t')).toEqual({ why: 'lost' });
  });
});
