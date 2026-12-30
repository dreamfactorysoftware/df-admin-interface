import { ComplianceStore } from '../compliance.store';
import { ReportReads } from '../compliance.types';
import { PersonalColumn } from 'src/app/adf-data-masking/masking-impact';
import {
  reads,
  realValues,
  valuesCaller,
} from 'src/app/shared/access/real-values.fixture';
import { ReportReader, ReportReaders } from '../report-readers';
import { DfComplianceReportComponent } from './df-compliance-report.component';

const reader = (name: string, sight: ReportReader['sight']) =>
  ({
    kind: 'key',
    name,
    sight,
    people: [],
    waiting: [],
  }) as unknown as ReportReader;

/** The first page's line about readers, with text keys for words. */
function who(over: Partial<ReportReaders>): string {
  const whoReads: ReportReaders = {
    list: [],
    unread: [],
    roleless: [],
    peopleWithoutRole: [],
    ...over,
  };
  const page = Object.create(DfComplianceReportComponent.prototype);
  page.store = {
    whoReads,
    reportFacts: { impact: { columns: [{}] } },
    t: (key: string, p?: Record<string, unknown>) =>
      p ? `${key}(${Object.values(p).join()})` : key,
  } as unknown as ComplianceStore;
  return page.whoWords();
}

describe('Report: record of reads', () => {
  const rows = (over: Partial<ReportReads> = {}) => {
    const page = Object.create(DfComplianceReportComponent.prototype);
    page.store = {
      reads: {
        real: 5,
        byAdmins: 5,
        masked: 3,
        tests: null,
        notKnown: 613,
        notKnownTests: null,
        notKnownBy: [],
        reasons: [{ reason: 'before_recording', count: 613 }],
        since: '2026-12-26T01:22:00Z',
        days: 30,
        ...over,
      },
      t: (key: string, p?: Record<string, unknown>) => {
        const said = key.replace('report.reads.', '');
        const count = p?.['count'] === undefined ? '' : `:${p['count']}`;
        return `${said}${count}${p?.['names'] ? `(${p['names']})` : ''}`;
      },
    } as unknown as ComplianceStore;
    return page.readRows;
  };

  it('counts what was real, masked and not known, with the reason', () => {
    expect(rows()).toEqual([
      {
        code: 'real',
        apps: '5',
        tests: null,
        notes: [{ text: 'byAdmins:5' }],
      },
      { code: 'masked', apps: '3', tests: null, notes: [] },
      {
        code: 'unknown',
        apps: '613',
        tests: null,
        notes: [{ text: 'why.before_recording', tables: '' }],
      },
    ]);
  });

  it('counts tests apart from the reads of apps', () => {
    const all = rows({ tests: { real: 4, masked: 1 }, notKnownTests: 13 });
    expect(
      all.map((r: { apps: string; tests: string }) => [r.apps, r.tests])
    ).toEqual([
      ['1', '4'],
      ['2', '1'],
      ['600', '13'],
    ]);
    expect(all[0].notes[0].text).toBe('byAdminsAll:5');
  });

  it('names the tables whose reads are not known, and how many are left', () => {
    const by = (table: string, count: number) => ({
      service: 'crm',
      table,
      reason: 'before_recording',
      count,
    });
    const tables = (notKnownBy: ReportReads['notKnownBy']) =>
      rows({ notKnownBy })[2].notes[0].tables;
    expect(tables([by('people', 600), by('vault', 13)])).toBe(
      'crm.people 600, crm.vault 13'
    );
    expect(tables([by('people', 600)])).toBe('elsewhere:13(crm.people 600)');
  });
});

describe('Report: who can read it, in short', () => {
  it('names the column somebody does not get', () => {
    const apart = { gets: 'masked', columns: [{ column: 'ssn', table: 'p' }] };
    const said = who({
      list: [{ ...reader('A', 'partly'), apart } as unknown as ReportReader],
    });
    expect(said).toMatch(/report\.short\.apart\.masked\(A,.*ssn\)/);
  });

  it('keeps those who only get masks apart', () => {
    expect(who({ list: [reader('A', 'clear'), reader('B', 'masked')] })).toBe(
      'report.short.withReal report.short.kind.key: A. report.short.getsMasked(B)'
    );
    expect(who({ list: [reader('B', 'masked')] })).toBe(
      'report.short.nobodyReal report.short.getsMasked(B)'
    );
  });

  it('does not call it only masked with an undecided column', () => {
    const waiting = [{ service: 'crm', table: 'p', column: 'id' }];
    expect(who({ list: [{ ...reader('B', 'masked'), waiting }] })).toBe(
      'report.short.getsUndecided(B)'
    );
  });

  it('never says nobody while a group could not be read', () => {
    expect(who({})).toBe('report.nobody');
    expect(who({ unread: ['admin'] })).toBe('report.unreadKind.admin');
  });
});

describe('Report: the first line', () => {
  const column = (service: string, table: string, name: string, kind: string) =>
    ({
      id: `${service}.${table}.${name}`,
      service,
      table,
      column: name,
      class: kind,
    }) as PersonalColumn;
  const page = (columns: PersonalColumn[], callers: unknown[]) => {
    const made = Object.create(DfComplianceReportComponent.prototype);
    made.store = {
      values: realValues(callers as never),
      whoReads: { list: [], unread: [], roleless: [], peopleWithoutRole: [] },
      reportFacts: { impact: { columns } },
      className: (kind: string) => kind,
      t: (key: string, p?: Record<string, unknown>) =>
        p ? `${p['kind']}[${p['columns']}] ${p['names']}` : key,
    };
    made.names = (list: PersonalColumn[]) => list.map(c => c.column).join(', ');
    return made;
  };
  const person = column('crm', 'people', 'name', 'person_name');
  const ssn = column('crm', 'vault', 'ssn', 'national_id');
  const admins = valuesCaller('admins', 'admins', {
    name: 'Administrators',
    reads: [reads('crm', 'vault', { ssn: 'real' })],
  });

  it('names the strictest kind that goes out, and what apps get of it', () => {
    const key = valuesCaller('key', 4, {
      name: 'Portal',
      reads: [reads('crm', 'people', { name: 'real' })],
    });
    expect(page([person, ssn], [key, admins]).strictWords).toBe(
      'national_id[ssn] Administrators person_name[name] Portal'
    );
  });

  it('names for everybody only the columns that they get', () => {
    const more = column('crm', 'vault', 'tax_id', 'national_id');
    const key = valuesCaller('key', 4, {
      name: 'Portal',
      reads: [reads('crm', 'vault', { ssn: 'real', tax_id: 'masked' })],
    });
    const all = valuesCaller('admins', 'admins', {
      name: 'Administrators',
      reads: [reads('crm', 'vault', { ssn: 'real', tax_id: 'real' })],
    });
    expect(page([ssn, more], [key, all]).strictWords).toBe(
      'national_id[ssn] Portal national_id[ssn, tax_id] Administrators'
    );
  });

  it('names health data too, behind stricter kinds and before a decision', () => {
    const code = {
      ...column('crm', 'visits', 'code', 'special_category'),
      verdict: 'review',
    } as PersonalColumn;
    const key = valuesCaller('key', 4, {
      name: 'Portal',
      reads: [
        reads('crm', 'vault', { ssn: 'real' }),
        reads('crm', 'visits', { code: 'real' }),
      ],
    });
    const made = page([ssn, code], [key]);
    const { t } = made.store;
    made.store.t = (key: string, p?: Record<string, unknown>) =>
      `${/Likely$/.test(key) ? 'likely ' : ''}${t(key, p)}`;
    expect(made.strictWords).toBe(
      'national_id[ssn] Portal likely special_category[code] Portal'
    );
  });

  it('says so when nothing goes out as it is', () => {
    const masked = valuesCaller('key', 4, {
      values: 'masked',
      reads: [reads('crm', 'people', { name: 'masked' })],
    });
    expect(page([person], [masked]).strictWords).toBe(
      'report.short.strictNone'
    );
  });
});

describe('Report: how often personal data was read', () => {
  const row = (kind: string, notKnown: number) => ({ kind, notKnown });
  const said = (over: Partial<ReportReads>) => {
    const page = Object.create(DfComplianceReportComponent.prototype);
    page.store = {
      requestLog: { since: new Date(), days: 90 },
      reads: {
        real: 0,
        byAdmins: 0,
        masked: 0,
        notKnown: 0,
        notKnownBy: [],
        reasons: [{ reason: 'before_recording', count: 1 }],
        since: null,
        days: 30,
        counted: { reads: 0, real: 0, masked: 0, notKnown: 0, filter: null },
        byCaller: [],
        starts: { fields: new Date().toISOString() },
        ...over,
      },
      said: (s: { key: string; params: Record<string, string> } | null) =>
        s ? `${s.key}:${s.params['count']}` : '',
      t: (key: string, p?: Record<string, unknown>) =>
        `${key.replace('report.', '')}${p ? `(${p['count'] ?? ''}${p['tables'] ?? ''}${p['said'] ?? ''})` : ''}`,
    };
    return page.countedWords;
  };
  const counted = (reads: number, notKnown: number) => ({
    reads,
    real: reads,
    masked: 0,
    notKnown,
    filter: null,
  });

  it('says none only when the log has no read at all', () => {
    expect(said({})).toBe('record.none()');
    expect(
      said({
        notKnown: 2,
        notKnownBy: [
          { service: 'crm', table: 'vault', reason: 'not_scanned', count: 2 },
        ],
      })
    ).toBe('record.nobodyOutside() record.hereNotKnown(2 (crm.vault 2))');
    expect(said({ real: 3 })).toBe('record.nobodyOutside() record.here()');
  });

  it('gives the number of reads from before the columns were recorded', () => {
    expect(
      said({
        counted: counted(8, 87),
        byCaller: [row('key', 87)] as never,
      })
    ).toBe(
      'record.personal(readPeriod.since:8) record.how() readPeriod.earlier:87'
    );
    expect(
      said({ counted: counted(0, 2), byCaller: [row('admin', 2)] as never })
    ).toBe(
      'record.noApp record.personal(readPeriod.noneSince:0) readPeriod.earlierAdmins:2'
    );
  });

  it('does not call reads earlier that came before a scan', () => {
    expect(
      said({
        counted: counted(8, 2),
        byCaller: [row('key', 2)] as never,
        reasons: [{ reason: 'not_scanned', count: 2 }],
      })
    ).toContain('readPeriod.more:2');
  });
});

describe('Report: finished or not', () => {
  const page = (store: object) => {
    const made = Object.create(DfComplianceReportComponent.prototype);
    made.store = {
      reportRead: true,
      reportMissing: [],
      reportService: null,
      exportFacts: {},
      ...store,
    };
    return made;
  };

  it('is printed only when it is complete', () => {
    const print = jest.spyOn(window, 'print').mockImplementation();
    page({ reportMissing: ['readers'] }).print();
    page({ reportRead: false }).print();
    expect(print).not.toHaveBeenCalled();
    page({}).print();
    expect(print).toHaveBeenCalledTimes(1);
    print.mockRestore();
  });

  it('stays on the screen while a missing part is read again', () => {
    const made = page({ reportMissing: ['readers'] });
    expect(made.ready).toBe(true);
    made.store.reportRead = false;
    expect(made.ready).toBe(true);
    // The same report about another API is another one.
    made.store.reportService = 'crm';
    expect(made.ready).toBe(false);
  });
});

describe('Report: a check that passes', () => {
  it('says what it leaves out once', () => {
    const page = Object.create(DfComplianceReportComponent.prototype);
    page.store = { passNote: () => 'One exception.' };
    const beside = (over: object) =>
      page.noteBeside({ status: 'pass', detail: 'All of them.', ...over });
    expect(beside({})).toBe('One exception.');
    expect(beside({ detail: 'One exception.' })).toBeNull();
    expect(beside({ status: 'fail' })).toBeNull();
  });
});
