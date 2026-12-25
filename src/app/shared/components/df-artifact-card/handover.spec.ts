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
  serviceName: 'claims',
  serviceLabel: 'Health claims',
  tables: ['claims', 'members'],
};

describe('handoverText', () => {
  it('has a call that works with the key', () => {
    const text = handoverText({ ...API, caller }, transloco, 'https://df.test');
    expect(text).toContain('Claims dashboard: Health claims');
    expect(text).toContain(
      "curl 'https://df.test/api/v2/claims/_table/members?limit=5'"
    );
    expect(text).toContain("-H 'X-DreamFactory-API-Key: abc123'");
    expect(text).toContain('https://df.test/api/v2/api_docs/claims');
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
