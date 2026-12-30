import { control } from './compliance-testing';
import {
  Asked,
  askedAbout,
  highOpen,
  levelOf,
  logWords,
  openByHarm,
  plainWords,
  titleOf,
  withAsked,
} from './compliance-words';

const open = (id: string, detail: string | null = 'Set X.') =>
  control({ id, status: 'fail', detail });

describe('words of the checks', () => {
  it('counts the open ones that matter most, and no others', () => {
    const all = openByHarm([
      open('platform.cors'),
      control({ id: 'platform.https' }),
    ]);
    const high = all.filter(c => c.status === 'fail' && levelOf(c) === 'high');
    expect(highOpen(all)).toBe(high.length);
    expect(highOpen([control({ id: 'platform.https' })])).toBe(0);
  });

  it('goes from high to low, whatever is lost meanwhile', () => {
    const order = openByHarm([
      open('platform.cors'),
      open('platform.log_retention'),
      open('access.ai'),
    ]).map(levelOf);
    expect(order).toEqual(['high', 'medium', 'low']);
  });

  it('puts first what cannot be made up for later, unknown checks last', () => {
    const order = openByHarm([
      open('new.check'),
      open('platform.session_ttl'),
      open('masking.mode'),
      control({ id: 'platform.https' }),
      open('platform.audit'),
    ]).map(c => c.id);
    expect(order).toEqual([
      'platform.audit',
      'masking.mode',
      'platform.session_ttl',
      'new.check',
    ]);
  });

  it('says a session limit in days, hours or minutes', () => {
    const said = (detail: string) =>
      plainWords(open('platform.session_ttl', detail), null);
    expect(
      said('Session tokens last 1440 minutes, renewed for 20160 minutes.')
    ).toEqual({ key: 'plain.session.days', params: { count: 14 } });
    expect(said('Session tokens last 120 minutes.')).toEqual({
      key: 'plain.session.hours',
      params: { count: 2 },
    });
    expect(said('Session tokens last 90 minutes.')?.params).toEqual({
      count: 90,
    });
    expect(said('Session tokens never expire.')?.key).toBe(
      'plain.sessionForever'
    );
  });

  it('goes by the code and its numbers, whatever the sentence says', () => {
    const said = (id: string, code: string, params = {}) =>
      plainWords({ ...open(id, 'Reworded.'), code, params }, null);
    expect(
      said('platform.session_ttl', 'too_long', {
        tokenMinutes: 60,
        renewMinutes: 20160,
      })
    ).toEqual({ key: 'plain.session.days', params: { count: 14 } });
    expect(said('platform.session_ttl', 'never_expires')?.key).toBe(
      'plain.sessionForever'
    );
    expect(said('platform.log_retention', 'too_short', { days: 90 })).toEqual({
      key: 'plain.retention',
      params: { days: 90 },
    });
    expect(said('masking.undecided', 'undecided', { count: 60 })).toEqual({
      key: 'plain.undecided',
    });
    expect(said('platform.https', 'unknown')).toBeNull();
    expect(said('platform.audit', 'not_logged')?.key).toBe('plain.audit');
  });

  it('titles an open check by what is wrong', () => {
    const c = { ...open('platform.https'), title: 'Https', openTitle: 'None' };
    expect(titleOf(c)).toBe('None');
    expect(titleOf({ ...c, status: 'pass' })).toBe('Https');
    expect(titleOf({ ...c, openTitle: null })).toBe('Https');
  });

  it('says of each open check how much is at stake', () => {
    expect(
      ['masking.mode', 'masking.undecided', 'platform.cors', 'new.check'].map(
        id => levelOf(open(id))
      )
    ).toEqual(['high', 'medium', 'low', 'medium']);
  });

  it('leaves the request log to the server where it checks that itself', () => {
    const c = { ...open('platform.audit'), code: 'request_log_short' };
    expect(plainWords(c, { since: new Date(), days: 90 })).toBeNull();
  });

  it('says nothing of its own when the server could not check', () => {
    const c = open(
      'platform.audit',
      'Could not be checked: see the DreamFactory log.'
    );
    expect(plainWords(c, null)).toBeNull();
    expect(plainWords(control({ id: 'platform.https' }), null)).toBeNull();
  });

  it('knows the request log: since when and for how long', () => {
    const since = new Date(2026, 11, 25, 20, 0);
    const c = open('platform.audit');
    expect(plainWords(c, { since, days: 90 })).toEqual({
      key: 'requestLog.days',
      params: {
        recorded: 'Calls are recorded since Dec 25, 2026, 20:00.',
        days: 90,
      },
    });
    expect(logWords({ since, days: 0 }).key).toBe('requestLog.forever');
    expect(logWords({ since, days: null }).key).toBe('requestLog.since');
    expect(logWords({ since: null, days: 90 }).key).toBe('requestLog.empty');
  });

  it('says for how long the log of calls is kept, only with both numbers', () => {
    const c = (params: object) => ({
      ...open('platform.request_log_retention'),
      params,
    });
    expect(plainWords(c({ days: 90, minDays: 365 }) as never, null)).toEqual({
      key: 'plain.requestLogRetention',
      params: { days: 90, minDays: 365 },
    });
    expect(plainWords(c({ days: 90 }) as never, null)).toBeNull();
  });

  it('keeps one note per check and its limit', () => {
    const note = (title: string, who: string): Asked => ({
      check: 'platform.session_ttl',
      title,
      who,
      at: '2026-12-25T20:00:00Z',
      by: 'Ada',
    });
    const c = (title: string) => control({ id: 'platform.session_ttl', title });
    let asked = withAsked([], c('60 minutes'), note('60 minutes', 'Tom'));
    asked = withAsked(asked, c('15 minutes'), note('15 minutes', 'Eve'));
    asked = withAsked(asked, c('60 minutes'), note('60 minutes', 'Ben'));
    expect(asked.map(a => a.who)).toEqual(['Eve', 'Ben']);
    expect(askedAbout(asked, c('60 minutes'))?.who).toBe('Ben');
    expect(withAsked(asked, c('15 minutes'), null).length).toBe(1);
  });
});
