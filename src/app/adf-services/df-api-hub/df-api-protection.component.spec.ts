import {
  provideRealValues,
  reads,
  realValues,
  valuesCaller,
} from 'src/app/shared/access/real-values.fixture';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { DfDataMaskingApiService } from 'src/app/adf-data-masking/data-masking-api.service';
import { DfSetupService } from 'src/app/shared/setup/df-setup.service';
import { DfApiProtectionComponent } from './df-api-protection.component';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const services = require('src/assets/i18n/services/en.json');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { columnCount, valuesState } = require('src/assets/i18n/en.json');

function row(
  tables: string[],
  callers = realValues([], { newKeys: 'masked' }),
  review = 0,
  undecided?: number,
  columns: object[] = []
) {
  TestBed.configureTestingModule({
    imports: [
      DfApiProtectionComponent,
      HttpClientTestingModule,
      MatSnackBarModule,
      RouterTestingModule,
      TranslocoTestingModule.forRoot({
        langs: { en: { services, columnCount, valuesState } },
        translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
        preloadLangs: true,
      }),
    ],
    providers: [
      {
        provide: DfSetupService,
        useValue: {
          state: () => ({ rows: [{ id: 1, personal: { undecided } }] }),
        },
      },
      provideRealValues(callers),
      {
        provide: DfDataMaskingApiService,
        useValue: {
          overview: () => of({ features: [] }),
          columns: () => of(columns),
          tables: () =>
            of([
              {
                service: 'claims',
                scannedAt: '2026-12-25T16:17:06Z',
                tables: [
                  {
                    name: 'members',
                    columns: { masked: 4, review },
                    ...(columns.length && {
                      strip: columns.map(c => ({ ...c, mark: 'clear' })),
                    }),
                  },
                  { name: 'plans', columns: { masked: 0 } },
                ],
              },
            ]),
        },
      },
    ],
  });
  const fixture = TestBed.createComponent(DfApiProtectionComponent);
  const page = fixture.componentInstance;
  page.service = { id: 1, name: 'claims' };
  page.isDatabase = true;
  page.tables = tables;
  fixture.detectChanges();
  return (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
    '[data-testid="guard-personalData"]'
  )!;
}

describe('DfApiProtectionComponent', () => {
  it('says how much of the API was scanned, and offers the rest', () => {
    const guard = row(['members', 'plans', 'claims']);
    expect(guard.textContent).toMatch(
      /4 personal columns, 2 of 3 tables scanned/
    );
    expect(guard.dataset['state']).toBe('idle');
    expect(guard.querySelector('[data-testid="guard-scan"]')).not.toBeNull();
  });

  it('is green when every table was looked at', () => {
    const guard = row(['members', 'plans']);
    expect(guard.textContent).not.toContain('tables');
    expect(guard.dataset['state']).toBe('ok');
  });

  it('counts as Data masking does, and names administrators last', () => {
    const admins = valuesCaller('admins', 'admins', {
      name: 'Administrators',
      reads: [reads('claims', 'members', { ssn: 'real' })],
    });
    const guard = row(
      ['members', 'plans'],
      realValues([admins], { newKeys: 'masked' }),
      1
    );
    expect(guard.textContent?.replace(/\s+/g, ' ')).toContain(
      '4 personal columns. No key reads personal data. New ones get it covered. Administrators see real values.'
    );
  });

  it('counts every undecided column that reaches nobody', () => {
    const open = (column: string, more = {}) => ({
      service: 'claims',
      table: 'members',
      column,
      verdict: 'clear',
      stands: 'decide',
      ...more,
    });
    const suggestions = [{ code: 'linked', text: '' }];
    const guard = row(['members', 'plans'], realValues([]), 0, 0, [
      open('member_id', { suggestions }),
      open('plan_id'),
      open('state', { stands: 'nothing_found' }),
    ]);
    expect(guard.textContent).toContain('2 more undecided');
  });

  it('is no open item where somebody chose the real values', () => {
    const values = realValues([
      valuesCaller('key', 4, {
        name: 'Web',
        reads: [reads('claims', 'members', { ssn: 'real' })],
      }),
    ]);
    const tables = ['members', 'plans'];
    const open = row(tables, values, 0, 1);
    expect(open.dataset['state']).toBe('open');
    TestBed.resetTestingModule();
    const chosen = row(tables, values, 0, 0);
    // Nor is it green: somebody does get real values.
    expect(chosen.dataset['state']).toBe('idle');
    expect(chosen.textContent?.replace(/\s+/g, ' ')).toContain(
      '4 personal columns. Real values for Web.'
    );
  });

  it('counts the keys that can call, and leads to their limits', () => {
    row(['members']);
    const fixture = TestBed.createComponent(DfApiProtectionComponent);
    const page = fixture.componentInstance;
    const key = (roleId: number, roleActive = true) =>
      ({ keyId: roleId, roleId, active: true, roleActive, rows: [] }) as never;
    const limit = (id: number, roleId: number) =>
      ({
        id,
        roleId,
        type: 'instance.role',
        rate: 9,
        period: 'minute',
      }) as never;
    page.service = { id: 1, name: 'claims' };
    page.callers = [key(1), key(2), key(3), key(4, false)];
    page.limits = [limit(11, 1), limit(12, 2), limit(14, 4)];
    const guard = page.guards().find(({ id }) => id === 'limit');
    expect(guard?.text.params).toEqual({ limited: 2, keys: 3 });
    expect(guard?.query).toEqual({ only: '11,12' });
  });
});
