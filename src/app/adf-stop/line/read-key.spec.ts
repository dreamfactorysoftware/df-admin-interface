import { aCaller } from '../../shared/calls/calls-testing';
import { TestBed } from '@angular/core/testing';
import { TranslocoService } from '@ngneat/transloco';
import { Subject, of } from 'rxjs';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import type { Reading } from 'src/app/shared/shell/line-readers';
import { readKey, readKeyText } from './read-key';

const KEY = 'ab12'.repeat(16);
const say = (key: string, params?: Record<string, unknown>) =>
  [key, ...Object.values(params ?? {})].join(' ');
const read = (text: string, active = true) =>
  readKeyText(
    text,
    [aCaller({ keyId: 5, name: 'Branch portal', apiKey: KEY, active })],
    say
  );

describe('readKeyText', () => {
  it('names the key and offers its page, the stop and its calls', () => {
    const found = read(KEY);
    expect(found?.words).toEqual([{ text: 'ab12ab12…', as: 'Branch portal' }]);
    expect(found?.entries.map(({ path }) => path)).toEqual([
      '/api-connections/api-keys/5',
      '/home/stop/5',
      '/api-connections/api-keys/5',
      '/activity',
    ]);
  });

  it('never puts the key into an address, a name or a list', () => {
    expect(JSON.stringify(read(KEY))).not.toContain(KEY);
    expect(JSON.stringify(readKeyText(KEY, [], say))).not.toContain(KEY);
  });

  it('says that a key was stopped', () =>
    expect(read(KEY, false)?.entries[1].label).toContain('stopped'));

  it('says that nobody here has a key, once the keys are known', () => {
    expect(readKeyText(KEY, [], say)?.entries[0].label).toBe(
      'stop.line.key.none'
    );
    expect(readKeyText(KEY, null, say)).toBeNull();
  });

  it('opens the calls of a request number, an address, a status', () => {
    const query = (text: string) => read(text)?.entries[0].query;
    expect(query('7f3a9c21-1111-4222-8333-444455556666')).toEqual({
      number: '7f3a9c21-1111-4222-8333-444455556666',
    });
    expect(query('from 10.0.0.7')).toEqual({ address: '10.0.0.7' });
    expect(query('403')).toEqual({ outcome: 'refused' });
    expect(query('error 429')).toEqual({ outcome: 'limited' });
    expect(query('500')).toEqual({ outcome: 'failed' });
  });

  it('leaves everything else to the search', () => {
    expect(read('members')).toBeNull();
    expect(read('room 404 on the left')).toBeNull();
  });

  it('offers to replace a key it knows', () =>
    expect(
      read(KEY)?.entries.find(({ id }) => id === 'line-key-replace')?.query
    ).toEqual({ replace: 1 }));

  describe('a pasted call', () => {
    const call = (key = KEY, address = 'claims/_table/plan_rates?limit=5') =>
      `curl "http://127.0.0.1/api/v2/${address}" \\\n  -H "X-DreamFactory-API-Key: ${key}"`;

    it('says whose key it is, the API and the table', () => {
      const found = read(call());
      expect(found?.as).toBe('stop.line.call.as');
      expect(found?.words).toEqual([
        { text: 'ab12ab12…', as: 'Branch portal' },
        { text: 'claims', as: 'stop.line.call.api' },
        { text: 'plan_rates', as: 'stop.line.call.table' },
      ]);
      expect(JSON.stringify(found)).not.toContain(KEY);
    });

    it('leads to what the key gets there, and to its calls', () => {
      const entries = readKeyText(
        call(),
        [
          aCaller({
            keyId: 5,
            name: 'Branch portal',
            apiKey: KEY,
            active: true,
            roleId: 2,
          }),
        ],
        say
      )!.entries;
      expect(entries[0]).toMatchObject({
        path: '/home',
        query: { caller: 'key:5', api: 'claims', columns: 'plan_rates' },
      });
      expect(entries[entries.length - 1].query).toEqual({
        key: '5',
        api: 'claims',
      });
    });

    it('says when it has no key, or one of another server', () => {
      expect(read(call('YOUR_API_KEY'))?.entries[0].label).toContain('noKey');
      expect(read(call('cd34'.repeat(16)))?.entries[0].label).toBe(
        'stop.line.key.none'
      );
    });

    it('is nothing special where it goes to another server', () =>
      expect(read('curl https://example.org/rates')).toBeNull());
  });

  it('knows the shape of a key before the keys are read', () => {
    const keys = new Subject<ReturnType<typeof aCaller>[]>();
    TestBed.configureTestingModule({
      providers: [
        { provide: DfCallersService, useValue: { all: () => keys } },
        {
          provide: TranslocoService,
          useValue: {
            translate: (key: string) => key,
            getActiveLang: () => 'en',
            load: () => of({}),
          },
        },
      ],
    });
    const seen: Array<Reading | null> = [];
    TestBed.runInInjectionContext(() => readKey.read(KEY)).subscribe(one =>
      seen.push(one)
    );
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ pending: true, entries: [] });
    expect(seen[0]?.words[0].as).toBe('stop.line.key.checking');
    keys.next([aCaller({ keyId: 5, name: 'Branch portal', apiKey: KEY })]);
    expect(seen[1]?.pending).toBeUndefined();
    expect(seen[1]?.words[0].as).toBe('Branch portal');
  });
});
