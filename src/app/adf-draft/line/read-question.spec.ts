import { changesAsked, isQuestion, meaningAsked } from './read-question';

describe('isQuestion', () => {
  it.each([
    'who can read members',
    'Which keys read claims',
    'what does Kiosk get',
    'can Kiosk read orders',
    'May Kiosk read orders',
    'does Kiosk read orders',
    'is Kiosk allowed to read orders',
    'Kiosk reads orders?',
    'Hi, can Kiosk read orders',
    'tell me who reads orders',
    'check whether Kiosk reads orders',
  ])('%s', text => expect(isQuestion(text)).toBe(true));

  it.each([
    'Kiosk reads orders',
    'Kiosk can read orders',
    'May reads orders',
    'could you please give Kiosk access to orders',
    'allow https://a.example.org/x?y=1',
    'list orders for Kiosk',
    '',
  ])('not: %s', text => expect(isQuestion(text)).toBe(false));
});

describe('changesAsked', () => {
  // A Monday.
  const now = new Date(2026, 11, 28, 9, 30);
  const day = (n: number, hour = 0) => new Date(2026, 11, n, hour);
  it.each([
    ['what changed since yesterday', day(27), null, 'since yesterday'],
    ['what changed yesterday?', day(27), day(28), 'yesterday'],
    ['who changed members today', day(28), null, 'today'],
    ['what changed since friday', day(25), null, 'since friday'],
    ['what happened since monday', day(21), null, 'since monday'],
    ['what changed since 17:00', day(27, 17), null, 'since 17:00'],
    ['what changed since 8am', day(28, 8), null, 'since 8am'],
    ['changes since 2026-12-24', day(24), null, 'since 2026-12-24'],
    [
      'what changed in the last 2 days',
      new Date(2026, 11, 26, 9, 30),
      null,
      'in the last 2 days',
    ],
  ])('%s', (text, since, until, words) =>
    expect(changesAsked(text, now)).toEqual({ since, until, words })
  );

  it('asks for no time where none was named', () => {
    expect(changesAsked('what changed?', now)).toEqual({
      since: null,
      until: null,
      words: '',
    });
    expect(changesAsked('Kiosk changes orders', now)).toBeNull();
    expect(changesAsked('who can change orders', now)).toBeNull();
  });
});

it('knows a question about a meaning', () => {
  expect(meaningAsked('what does status mean')).toBe(true);
  expect(meaningAsked('who reads status')).toBe(false);
});
