import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import {
  ActivatedRoute,
  convertToParamMap,
  provideRouter,
} from '@angular/router';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { BehaviorSubject, NEVER, of } from 'rxjs';
import { DfCompareService } from '../shared/compare/df-compare.service';
import { DfPaidReadsService } from '../shared/live/paid-reads.service';
import { DfRulesService } from '../shared/rules/df-rules.service';
import { DfMayOpenService } from '../shared/shell/may-open.service';
import { DfCallsService } from '../shared/calls/df-calls.service';
import { DfUserDataService } from '../shared/services/df-user-data.service';
import {
  provideRealValues,
  realValues,
} from '../shared/access/real-values.fixture';
import type { Line } from '../shared/compare/compare.logic';
import { DfShowPageComponent } from './df-show-page.component';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const compare = require('../../assets/i18n/compare/en.json');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const rules = require('../../assets/i18n/rules/en.json');

describe('DfShowPageComponent', () => {
  let read: jest.Mock;
  let answers: unknown = NEVER;
  let compared: unknown = NEVER;
  let log: jest.Mock;
  let refused: object[] = [];

  function create(api: string, charged = false, masking = true) {
    read = jest.fn(() => answers);
    log = jest.fn(() =>
      of({ rows: refused, since: new Date(0), refusedSince: null })
    );
    const apis = [api, 'other'].map(name => ({
      name,
      label: name,
      kind: 'tables',
      on: true,
      charged,
    }));
    const query = new BehaviorSubject(
      convertToParamMap({ api, table: 'people' })
    );
    TestBed.configureTestingModule({
      imports: [
        DfShowPageComponent,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({
          langs: { en: { rules }, 'compare/en': compare },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { queryParamMap: query } },
        {
          provide: DfRulesService,
          useValue: {
            apis: signal(apis),
            book: signal({ facts: { values: masking ? {} : null } }),
            state: signal('ready'),
            tables: () => ({ names: ['people'], state: 'ready' }),
          },
        },
        {
          provide: DfCompareService,
          useValue: { read, suggest: () => NEVER, forMeeting: () => compared },
        },
        provideRealValues(),
        { provide: DfCallsService, useValue: { summary: log } },
        { provide: DfMayOpenService, useValue: { mayOpen: () => true } },
        { provide: DfPaidReadsService, useValue: { isAgreed: () => false } },
        { provide: DfUserDataService, useValue: { userData$: of(null) } },
      ],
    });
    const fixture = TestBed.createComponent(DfShowPageComponent);
    fixture.detectChanges();
    const q = (id: string) =>
      fixture.nativeElement.querySelector(`[data-testid="${id}"]`);
    return { fixture, query, q };
  }

  it('reads no row before somebody presses, and the next table at once', () => {
    const { fixture, query, q } = create('crm');
    expect(read).not.toHaveBeenCalled();
    q('show-read').click();
    expect(read).toHaveBeenCalledWith('crm', 'people');
    query.next(convertToParamMap({ api: 'crm', table: 'visits' }));
    fixture.detectChanges();
    expect(read).toHaveBeenLastCalledWith('crm', 'visits');
  });

  it('leads to the checks for an audit, where there are any', () => {
    const { q } = create('crm');
    expect(q('show-audit').getAttribute('href')).toBe(
      '/api-security/compliance'
    );
    TestBed.resetTestingModule();
    expect(create('crm', false, false).q('show-audit')).toBeNull();
  });

  it('shows made-up people at once, and asks again for real ones', () => {
    const { fixture, query } = create('sample_claims');
    expect(read).toHaveBeenCalledTimes(1);
    query.next(convertToParamMap({ api: 'other', table: 'people' }));
    fixture.detectChanges();
    expect(read).toHaveBeenCalledTimes(1);
  });

  /** People with a number, asked for with these keys. */
  function ready(keys: Array<Partial<Line>>) {
    const row = { id: 1, ssn: '1', email: 'paula.lind@example.com' };
    const cells = (kind: string) =>
      Object.values(row).map((value, i) => ({
        kind: i === 1 ? kind : 'real',
        text: i === 1 && kind === 'masked' ? '••••' : `${value}`,
        personal: i === 1,
      }));
    const line = (over: Partial<Line>, kind = 'masked') => ({
      id: 'you',
      kind: 'you',
      name: '',
      outcome: 'masked',
      masked: 1,
      given: 3,
      atLeast: false,
      status: 200,
      cells: cells(kind),
      ...over,
    });
    const column = { service: 'sample_claims', table: 'people', column: 'ssn' };
    answers = of({
      service: 'sample_claims',
      table: 'people',
      personal: ['ssn'],
      unchecked: [],
      own: { status: 200, row, masked: [] },
      records: [row],
      keys: [],
      scan: [{ ...column, verdict: 'masked', class: 'national_id' }],
      readers: null,
      values: { ...realValues([], { canSet: true }), newKeys: 'real' },
    });
    compared = of({
      at: new Date(),
      picture: {
        fields: Object.keys(row),
        more: [],
        total: 3,
        personal: true,
        lines: [
          line({}, 'real'),
          ...keys.map((over, i) =>
            line(
              { id: `key-${i}`, kind: 'key', ...over } as Partial<Line>,
              over.outcome === 'everything' ? 'real' : 'masked'
            )
          ),
        ],
      },
    });
    const made = create('sample_claims');
    answers = compared = NEVER;
    return made;
  }
  it('says nothing about apps on paper while there is none', () => {
    const { q, query, fixture } = ready([
      { kind: 'none', outcome: 'nothing', cells: [] },
    ]);
    query.next(
      convertToParamMap({
        api: 'sample_claims',
        table: 'people',
        view: 'paper',
      })
    );
    fixture.detectChanges();
    expect(said(q('show-sheet'))).toContain(
      'Somebody without a key got nothing from people'
    );
    expect(said(q('show-sheet'))).not.toContain('no app or AI agent');
  });

  const onPaper = (made: ReturnType<typeof ready>) => {
    made.query.next(
      convertToParamMap({
        api: 'sample_claims',
        table: 'people',
        view: 'paper',
      })
    );
    made.fixture.detectChanges();
    return made;
  };

  it('puts what the log says was refused before what was tried now', () => {
    const at = new Date(2026, 11, 26, 4, 36);
    const row = { appId: 0, caller: 'A', service: 'other', lastRefusedAt: at };
    refused = [
      { ...row, table: 'vault', refused: 3 },
      { ...row, appId: 7, refused: 5 },
    ];
    const made = ready([{ name: 'A' }]);
    expect(log).not.toHaveBeenCalled();
    const { q } = onPaper(made);
    const rows = q('show-tries').querySelectorAll('li');
    expect(said(rows[0])).toContain('A was refused 3 times in the last 7 days');
    expect(said(rows[0])).toContain('last: vault, other, Dec 26, 2026, 04:36');
    expect(rows[1].dataset['testid']).toBeUndefined();
    refused = [];
  });

  it('has no line about refusals where the log has none', () => {
    const { q } = onPaper(ready([{ name: 'A' }]));
    expect(log).toHaveBeenCalled();
    expect(q('show-refused-before')).toBeNull();
  });

  it('leaves out new keys and open tasks once it is for somebody', () => {
    const { q, fixture } = onPaper(
      ready([{ name: 'A' }, { id: 'newKey', kind: 'newKey' }])
    );
    const sheet = () => said(q('show-sheet'));
    expect(sheet()).toContain('Any new key');
    expect(q('show-open')).not.toBeNull();
    const field = q('show-for') as HTMLInputElement;
    field.value = ' ';
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(q('show-open')).not.toBeNull();
    field.value = 'The board';
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(sheet()).not.toContain('Any new key');
    expect(q('show-open')).toBeNull();
    expect(sheet()).toContain('What was tried');
  });

  const said = (part: Element | null) =>
    part?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  it('says what was done, and counts an agent and its key once', () => {
    const { q } = ready([
      {
        name: 'Claude Desktop',
        agents: [{ name: 'Data agent', via: 'Claude Desktop' }],
      },
    ]);
    expect(said(q('show-title'))).toContain(
      'Asked with the key made for Claude Desktop: one record of people comes back with no national ID'
    );
    expect(said(q('show-table'))).not.toContain('Data agent');
  });

  it('names all callers while they are fewer than five', () => {
    const { q, fixture } = ready([{ name: 'A, B, C, D' }]);
    expect(said(q('show-table'))).toContain('A, B, C, and D get');
    fixture.destroy();
    TestBed.resetTestingModule();
    const many = ready([{ name: 'A, B, C, D, E' }]);
    expect(said(many.q('show-table'))).toContain('A, B, and 3 more get');
  });

  it('has a button beside new keys that get everything', () => {
    const { q } = ready([{ name: 'A' }]);
    expect(q('show-new-keys').querySelector('button')).not.toBeNull();
  });

  it('lets a mail address break before its @ only', () => {
    const { q } = ready([{ name: 'A' }]);
    const mail = [...q('show-table').querySelectorAll('.text')].find(
      (one: Element) => one.textContent?.includes('@')
    );
    expect(said(mail)).toBe('paula.lind@example.com');
    expect(mail.querySelectorAll('wbr')).toHaveLength(1);
  });

  it('still asks first where reading costs money', () => {
    const { q } = create('crm', true);
    expect(read).not.toHaveBeenCalled();
    expect(q('show-read')).toBeNull();
    expect(q('show-agree')).not.toBeNull();
  });
});
