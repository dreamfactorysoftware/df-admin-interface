import { Clipboard } from '@angular/cdk/clipboard';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { DfCallContextService } from 'src/app/shared/calls/df-call-context.service';
import { Call } from 'src/app/shared/calls/calls.types';
import { DfCallCountsService } from 'src/app/shared/calls/df-call-counts.service';
import { DfCallsService } from 'src/app/shared/calls/df-calls.service';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { DfSystemConfigDataService } from 'src/app/shared/services/df-system-config-data.service';
import { DfKeyAddressesService } from '../df-key-addresses/key-addresses.service';
import { DfKeyUseComponent } from './df-key-use.component';

const DAY = 86_400_000;
const week = {
  calls: '9',
  rows: '30',
  refused: '2',
  limited: '',
  tests: '',
  since: '',
  last: 'Today 08:00',
  known: '',
  onlyTested: false,
};

describe('the use of a key', () => {
  const counts = { read: jest.fn() };
  const addresses = { read: jest.fn() };
  const calls = { collect: jest.fn(), summary: jest.fn() };
  const mine = '192.168.32.1';
  const open = (more: Partial<typeof week> = {}, about: string[] = []) => {
    TestBed.configureTestingModule({
      imports: [
        DfKeyUseComponent,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        { provide: ActivatedRoute, useValue: {} },
        { provide: DfCallCountsService, useValue: counts },
        { provide: DfCallsService, useValue: calls },
        { provide: DfCallersService, useValue: { all: () => of([]) } },
        {
          provide: DfCallContextService,
          useValue: { personal: () => of(null) },
        },
        { provide: DfKeyAddressesService, useValue: addresses },
        {
          provide: DfSnackbarService,
          useValue: { openSnackBar: jest.fn() },
        },
        {
          provide: DfSystemConfigDataService,
          useValue: { environment: { client: { ipAddress: mine } } },
        },
      ],
    });
    const fixture = TestBed.createComponent(DfKeyUseComponent);
    fixture.componentInstance.appId = 4;
    fixture.componentInstance.week = { ...week, ...more };
    fixture.componentInstance.about = about;
    fixture.componentInstance.ngOnChanges();
    fixture.detectChanges();
    return (id: string): HTMLElement | null =>
      fixture.nativeElement.querySelector(`[data-testid="${id}"]`);
  };
  const used = { appId: 4, ok: 3, refused: 1, limited: 0, failed: 0, rows: 12 };
  const answer = (at: Date, realFields: string[]) =>
    ({ outcome: 'ok', at, realFields, maskedFields: [] }) as unknown as Call;

  beforeEach(() => {
    counts.read
      .mockReset()
      .mockReturnValue(
        of({ rows: [used], atLeast: false, tests: 'all', recorded: {} })
      );
    addresses.read.mockReset().mockReturnValue(of(null));
    calls.summary.mockReset().mockReturnValue(of(null));
    calls.collect.mockReset().mockReturnValue(
      of({
        rows: [
          answer(new Date(), []),
          answer(new Date(Date.now() - 3 * DAY), ['ssn']),
        ],
        before: null,
      })
    );
  });

  it('puts 24 hours beside 7 days', () => {
    const find = open();
    expect(find('key-calls-today')?.textContent).toBe('4');
    expect(find('key-calls-count')?.textContent).toBe('9');
    expect(find('key-calls-count')?.getAttribute('href')).toBe(
      '/activity?tests=0&key=4'
    );
    const { since } = counts.read.mock.calls[0][0];
    expect(Math.round((Date.now() - since) / 60_000)).toBe(24 * 60);
    const [, today, all] = Array.from(
      find('key-use-personal')?.children ?? []
    ).map(cell => cell.textContent);
    expect(today).toContain('use.none');
    expect(all).toContain('ssn');
    // The server keeps no addresses.
    expect(find('key-use-addresses')).toBeNull();
  });

  it('says that today is unusual, and that an address is shared', () => {
    const noon = new Date();
    const old = new Date(Date.now() - 6 * DAY);
    calls.summary.mockReturnValue(
      of({
        rows: [
          { ...used, ok: 60, service: 'claims', table: 'claims', verb: 'GET' },
          {
            ...used,
            service: 'claims',
            table: 'members',
            verb: 'GET',
            firstAt: noon,
          },
        ].map(row => ({ firstAt: old, ...row })),
        truncated: false,
        since: old,
      })
    );
    addresses.read.mockReturnValue(
      of({
        resource: [
          {
            address: mine,
            firstAt: old.toISOString(),
            lastAt: noon.toISOString(),
            calls: 4,
            refused: 0,
          },
        ],
        meta: {},
      })
    );
    const find = open();
    const verdict = find('key-use-verdict');
    expect(verdict?.getAttribute('data-odd')).toBe('true');
    expect(verdict?.textContent).toContain('use.verdict.odd');
    // Nobody called from anywhere else.
    expect(find('key-use-shared')?.textContent).toContain('use.oneForAll');
  });

  it('copies what is known of the key, and the date only once', () => {
    calls.collect.mockReturnValue(
      of({
        rows: [
          {
            ...answer(new Date(), ['ssn']),
            verb: 'GET',
            service: 'claims',
            table: 'members',
            rows: 5,
            clientIp: '10.0.0.7',
          },
        ],
        before: null,
      })
    );
    const find = open({ since: 'Since then.' }, ['Key App', 'Stopped']);
    expect(find('key-since')?.textContent).toBe('Since then.');
    // Which column it was stands with its table.
    expect(find('key-read-today')?.textContent).toContain('members');
    const copy = jest
      .spyOn(TestBed.inject(Clipboard), 'copy')
      .mockReturnValue(true);
    find('key-summary')?.click();
    const lines = copy.mock.calls[0][0].split('\n');
    expect(lines.slice(0, 2)).toEqual(['Key App', 'Stopped']);
    expect(lines).toEqual(
      expect.arrayContaining([
        'en.apps.summary.lastFrom',
        'en.apps.summary.read',
        'Since then.',
      ])
    );
  });

  it('gives no verdict on what it does not know', () => {
    const find = open();
    expect(find('key-use-verdict')).toBeNull();
    expect(find('key-use-shared')).toBeNull();
  });

  it('asks for nothing more about a key without calls', () => {
    const find = open({ calls: '0' });
    expect(calls.collect).not.toHaveBeenCalled();
    expect(addresses.read).not.toHaveBeenCalled();
    expect(find('key-use-personal')).toBeNull();
  });
});
