import { TranslocoService } from '@ngneat/transloco';
import { Caller } from '../../access/access.types';
import { handoverText } from './handover';

const transloco = {
  translate: (key: string) => key.split('.').slice(-2).join('.'),
} as unknown as TranslocoService;
const caller = {
  name: 'Claims dashboard',
  apiKey: 'abc123',
  rows: [
    {
      service: 'claims',
      component: '_table/members/*',
      verbMask: 1,
      requestorMask: 1,
    },
  ],
} as unknown as Caller;
const API = {
  codes: 'classic' as const,
  serviceName: 'claims',
  serviceLabel: 'Health claims',
  tables: ['claims', 'members'],
};

describe('handoverText', () => {
  it('has a call that works with the key', () => {
    const text = handoverText({ ...API, caller }, transloco, 'https://df.test');
    expect(text).toContain('Claims dashboard: Health claims');
    expect(text).toContain(
      'curl "https://df.test/api/v2/claims/_table/members?limit=5"'
    );
    expect(text).toContain('-H "X-DreamFactory-API-Key: abc123"');
    expect(text).toContain('developer.answers');
  });

  it('names the tables it can change', () => {
    const row = caller.rows[0];
    const text = (rows: object[]) =>
      handoverText(
        { ...API, caller: { ...caller, rows } as Caller },
        transloco,
        'https://df.test'
      );
    const both = text([
      row,
      { ...row, component: '_table/claims/*', verbMask: 3 },
    ]);
    expect(both).toContain('tables.read (GET): members');
    expect(both).toContain('tables.change (GET, POST): claims');
    expect(text([{ ...row, verbMask: 2 }])).toContain(
      'tables.write (POST): members'
    );
  });

  it('has the rate limit of the key', () => {
    const limits = [{ rate: 60, period: 'minute' }];
    const text = handoverText(
      { ...API, caller: { ...caller, limits } },
      transloco,
      'https://df.test'
    );
    expect(text).toContain('limit.minute');
    expect(text).toContain('429 ');
  });

  it('names the docs where they list calls for the key', () => {
    const docs = 'https://df.test/api/v2/api_docs/claims';
    const all = { ...caller.rows[0], component: '*' };
    const text = (rows: Caller['rows']) =>
      handoverText(
        { ...API, caller: { ...caller, rows } },
        transloco,
        'https://df.test'
      );
    expect(text([all])).toContain(docs);
    expect(text(caller.rows)).not.toContain(docs);
  });

  it('says when its address only works on this computer', () => {
    const local = 'http://localhost:8080';
    expect(handoverText(API, transloco, local)).toContain('developer.local');
    expect(handoverText(API, transloco, 'https://df.test')).not.toContain(
      'developer.local'
    );
  });

  it('leaves a placeholder without a key', () => {
    expect(handoverText(API, transloco, 'https://df.test')).toContain(
      'X-DreamFactory-API-Key: YOUR_API_KEY'
    );
  });

  it('has no table call for an API without tables', () => {
    expect(
      handoverText({ ...API, tables: [] }, transloco, 'https://df.test')
    ).not.toContain('curl');
  });
});
