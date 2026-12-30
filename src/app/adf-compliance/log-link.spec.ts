import { logLink, notKnownOf } from './log-link';

const ago = (days: number) =>
  new Date(Date.now() - days * 86_400_000)
    .toISOString()
    .slice(0, 19)
    .replace('T', ' ');

describe('logLink', () => {
  const filter = {
    personal: 'any',
    service: 'crm',
    table: 'people',
    app_id: 4,
    admins: false,
    outcome: 'ok',
    console: false,
    since: ago(30),
    until: ago(0),
  };

  it('keeps every part of the filter behind a number', () => {
    expect(logLink(filter)).toMatchObject({
      personal: 'any',
      api: 'crm',
      table: 'people',
      key: 4,
      admins: 0,
      outcome: 'ok',
      tests: 0,
      days: 30,
    });
  });

  it('starts at the moment the server counted from', () => {
    const since = ago(3);
    expect(logLink({ since })['since']).toBe(
      new Date(`${since.replace(' ', 'T')}Z`).toISOString()
    );
  });

  it('asks for the calls nobody can tell apart', () => {
    expect(logLink(notKnownOf(filter))).toMatchObject({
      personal: 'not_known',
      key: 4,
    });
  });
});
