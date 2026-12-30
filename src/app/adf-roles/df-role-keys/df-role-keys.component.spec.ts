import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { DfKeyCallsService } from 'src/app/adf-apps/df-manage-apps/key-calls.service';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { inText } from 'src/app/shared/calls/when';
import { DfRoleKeysComponent } from './df-role-keys.component';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const ROLES = require('../../../assets/i18n/roles/en.json');

const logOf = (over: object) => ({
  look: new Set(),
  counts: new Map(),
  last: new Map(),
  denied: new Map(),
  atLeast: false,
  from: new Date(Date.now() - 30 * 864e5),
  known: 'Dec 20, 09:00',
  since: '',
  begins: '',
  ...over,
});

const caller = (keyId: number, more = {}) => ({
  keyId,
  name: `key ${keyId}`,
  roleId: 1,
  active: true,
  roleActive: true,
  usageKnown: true,
  calls: 2,
  lastUsedAt: new Date(),
  lastDeniedAt: null,
  ...more,
});

describe('the keys of a role', () => {
  const show = (callers: object[], log: object | null) => {
    TestBed.configureTestingModule({
      imports: [
        DfRoleKeysComponent,
        TranslocoTestingModule.forRoot({
          langs: { en: { roles: ROLES } },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        { provide: ActivatedRoute, useValue: {} },
        { provide: DfCallersService, useValue: { all: () => of(callers) } },
        { provide: DfKeyCallsService, useValue: { read: () => of(log) } },
      ],
    });
    const fixture = TestBed.createComponent(DfRoleKeysComponent);
    fixture.componentInstance.roleId = 1;
    fixture.detectChanges();
    return fixture;
  };
  const lights = (callers: object[], log: object | null) =>
    show(callers, log)
      .componentInstance.keys()
      ?.map(({ state }) => state.light);
  const usage = (callers: object[], log: object | null) =>
    [...show(callers, log).nativeElement.querySelectorAll('.usage')].map(el =>
      el.textContent.trim()
    );
  const lastDeniedAt = new Date();

  it('carry the light of the list of keys', () => {
    const keys = [
      caller(4),
      caller(5, { lastDeniedAt }),
      caller(6, { active: false, lastDeniedAt }),
      caller(7, { roleActive: false, lastDeniedAt }),
      caller(8, { roleId: 2 }),
    ];
    expect(lights(keys, logOf({ look: new Set([4, 6]) }))).toEqual([
      'open',
      'ok',
      'idle',
      'idle',
    ]);
  });

  it('go by the dates without a log of calls', () => {
    const keys = [caller(4), caller(5, { lastDeniedAt })];
    expect(lights(keys, null)).toEqual(['ok', 'open']);
  });

  it('show the calls of the log, not of the older statistics', () => {
    const now = new Date();
    const old = new Date(2020, 0, 5, 9, 12);
    const keys = [
      caller(4, { calls: 999 }),
      caller(5, { lastUsedAt: old }),
      caller(6, { lastUsedAt: null }),
      // Newer than the log, and not in it: a look-up or a test.
      caller(7),
    ];
    const log = {
      counts: new Map([[4, { calls: 1204 }]]),
      last: new Map([[4, now]]),
      denied: new Map(),
    };
    expect(usage(keys, logOf(log))).toEqual([
      `1,204 calls in 7 days, last call ${inText(now)}`,
      'No calls in 7 days, last call Jan 5, 2020, 09:12',
      'No calls yet',
      'No calls since Dec 20, 09:00',
    ]);
  });

  it('name the date where the log is younger than 7 days', () => {
    const now = new Date();
    const log = {
      counts: new Map([[4, { calls: 1 }]]),
      last: new Map([[4, now]]),
      denied: new Map(),
      since: 'Calls are recorded since Dec 20, 09:00.',
      begins: 'Dec 20, 09:00',
    };
    expect(usage([caller(4)], logOf(log))).toEqual([
      `1 call since Dec 20, 09:00, last call ${inText(now)}`,
    ]);
  });

  it('name no date that is later than calls they count', () => {
    const now = new Date();
    const log = {
      counts: new Map([[4, { calls: 1 }]]),
      last: new Map([[4, now]]),
      // Refused ones are known for a shorter time.
      since: 'Calls are recorded since Dec 20, 09:00.',
    };
    expect(usage([caller(4)], logOf({ ...log, begins: '' }))).toEqual([
      `1 call in 7 days, last call ${inText(now)}`,
    ]);
  });

  it('say how many of the calls were refused, since the key was made', () => {
    const now = new Date();
    const createdAt = new Date(now.getTime() - 864e5);
    const log = {
      counts: new Map([[4, { calls: 39, ok: 26, refused: 13 }]]),
      last: new Map([[4, now]]),
      denied: new Map([[4, now]]),
      look: new Set([4]),
      begins: 'Dec 20, 09:00',
    };
    expect(usage([caller(4, { createdAt })], logOf(log))[0]).toMatch(
      new RegExp(
        `^39 calls since ${inText(createdAt)}, last call ${inText(now)}, 13 of them refused$`
      )
    );
  });
});
