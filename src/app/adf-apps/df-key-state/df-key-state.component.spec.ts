import { DfPaidReadsService } from 'src/app/shared/live/paid-reads.service';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { ActivatedRoute } from '@angular/router';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { EMPTY, NEVER, Observable, of, throwError } from 'rxjs';
import { Caller } from 'src/app/shared/access/access.types';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { DfApiLookupService } from 'src/app/shared/components/df-scope-map/api-lookup.service';
import { ROLE_SERVICE_TOKEN } from 'src/app/shared/constants/tokens';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { DfCallsService } from 'src/app/shared/calls/df-calls.service';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { DfKeyCallsService } from '../df-manage-apps/key-calls.service';
import { DfKeyControlService } from '../key-control/df-key-control.service';
import { DfKeyRefusalComponent } from './df-key-refusal.component';
import { DfKeyStateComponent } from './df-key-state.component';

const app = {
  id: 4,
  name: 'Dashboard',
  apiKey: 'abc',
  isActive: true,
  roleId: 1,
  roleByRoleId: { name: 'Reader', isActive: true },
} as any;
const caller = {
  keyId: 4,
  name: 'Dashboard',
  roleId: 1,
  roleName: 'Reader',
  roleActive: true,
  active: true,
  rows: [
    {
      service: 'claims',
      component: '_table/claims/*',
      verbMask: 1,
      requestorMask: 1,
    },
  ],
  calls: 7,
  lastUsedAt: new Date(),
  lastDeniedAt: null,
  lastService: 'claims',
  topServices: [],
  usageKnown: true,
} as unknown as Caller;

describe('the state of a key', () => {
  const control = {
    stopAndWatch: jest.fn(),
    start: jest.fn(),
    call: jest.fn(),
    tryOld: jest.fn(),
    stopOf: jest.fn(),
    replacedOf: jest.fn(),
    oldKeys: jest.fn(),
    endOldKey: jest.fn(),
    lastDay: jest.fn(),
  };
  const keyCalls = { read: jest.fn() };
  const role = { get: jest.fn(), patch: jest.fn() };
  let shown: Caller;
  let fixture: ComponentFixture<DfKeyStateComponent>;

  beforeEach(() => {
    [...Object.values(control), ...Object.values(role)].forEach(mock =>
      mock.mockReset()
    );
    shown = caller;
    control.stopOf.mockReturnValue(of(null));
    control.replacedOf.mockReturnValue(of(null));
    control.lastDay.mockReturnValue(of(undefined));
    keyCalls.read.mockReset().mockReturnValue(of(null));
    TestBed.configureTestingModule({
      imports: [
        DfKeyStateComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        { provide: ActivatedRoute, useValue: {} },
        { provide: DfKeyControlService, useValue: control },
        { provide: DfSnackbarService, useValue: { openError: jest.fn() } },
        { provide: DfKeyCallsService, useValue: keyCalls },
        { provide: ROLE_SERVICE_TOKEN, useValue: role },
        {
          provide: DfCallersService,
          useValue: { all: () => of([shown]), watch: () => of(shown) },
        },
        {
          provide: DfApiLookupService,
          useValue: {
            apis: () =>
              of([{ id: 10, name: 'claims', label: 'Claims', isActive: true }]),
            paths: () => of(['_table/claims/*', '_table/members/*']),
          },
        },
      ],
    });
  });

  const open = (more = {}) => {
    fixture = TestBed.createComponent(DfKeyStateComponent);
    TestBed.inject(DfPaidReadsService).agree('claims');
    fixture.componentInstance.app = { ...app, ...more };
    fixture.componentInstance.sample = 'claims/_table/claims';
    fixture.componentInstance.ngOnChanges({
      app: { firstChange: true } as any,
    });
    fixture.detectChanges();
    return fixture.componentInstance;
  };

  it('keeps the last test with its time, also in the summary', () => {
    const at = new Date();
    at.setHours(0, 0, 0, 0);
    const calls = jest
      .spyOn(TestBed.inject(DfCallsService), 'calls')
      .mockReturnValue(
        of({
          rows: [
            // What an administrator changed here is no test of the key.
            { console: true, userId: 1, verb: 'POST', lookup: false },
            {
              console: true,
              userId: null,
              verb: 'POST',
              table: 'claims',
              status: 403,
              outcome: 'refused',
              at,
            },
          ],
          before: null,
        } as any)
      );
    const page = open({ createdDate: '2026-12-01 10:00:00' });
    page.callsListed = true;
    expect(calls).toHaveBeenCalledWith(
      expect.objectContaining({
        appId: 4,
        console: true,
        lookup: false,
        // Earlier ones are of a deleted key with this number.
        since: new Date('2026-12-01T10:00:00Z'),
      })
    );
    expect(page.testLine()).toEqual({
      key: 'last.refused',
      light: 'idle',
      params: { time: '00:00', status: 403, what: 'POST claims' },
    });
    expect(page.about()).toContain('en.apps.check.last.refused');
  });

  it('leaves out a test that was refused while the key was stopped', () => {
    const test = (reason: string | null, status: number) => ({
      console: true,
      userId: null,
      verb: 'GET',
      table: 'claims',
      status,
      reason,
      outcome: status === 200 ? 'ok' : 'refused',
      at: new Date(),
    });
    jest.spyOn(TestBed.inject(DfCallsService), 'calls').mockReturnValue(
      of({
        rows: [test('key_off', 403), test(null, 200)],
        before: null,
      } as never)
    );
    const said = (isActive: boolean) => {
      const page = open({ isActive });
      page.callsListed = true;
      return page.testLine()?.key;
    };
    expect(said(true)).toBe('last.ok');
    expect(said(false)).toBe('last.refused');
  });

  it('stops the key and shows what a call gets then', async () => {
    control.stopAndWatch.mockReturnValue(of(undefined));
    control.call.mockResolvedValue(403);
    const page = open();
    const changed = jest.fn();
    page.changed.subscribe(changed);
    expect(page.state()?.word).toBe('working');
    page.toggle();
    await Promise.resolve();
    expect(control.call).toHaveBeenCalledWith(
      expect.objectContaining({ id: 4 }),
      'claims/_table/claims'
    );
    expect(page.state()?.word).toBe('stopped');
    expect(page.checkLine()).toMatchObject({ key: 'refused', light: 'idle' });
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('shows a test call of a stopped key that was answered', async () => {
    control.call.mockResolvedValue(200);
    const page = open({ isActive: false });
    await page.send(null);
    expect(page.checkLine()).toMatchObject({
      key: 'stillWorks',
      light: 'open',
    });
  });

  describe('a test of what it may change', () => {
    const refused = { api: 'claims', table: 'members' };
    const real = globalThis.fetch;
    const fetched = jest.fn();
    beforeEach(() => {
      fetched.mockReset();
      globalThis.fetch = fetched;
      control.call.mockResolvedValue(200);
    });
    afterEach(() => (globalThis.fetch = real));
    const line = async (changes: object, status = 401) => {
      fetched.mockResolvedValue({ status });
      // Its refusal is remembered as one of these pages, so of no other key.
      const page = open({ id: 44 });
      await page.send('claims/_table/claims', true, changes as never);
      return page.checkLine();
    };

    it('is refused where it only reads', async () => {
      expect(await line({ refused, may: null })).toMatchObject({
        key: 'writeRefused',
        light: 'ok',
        params: { table: 'members', status: 200, write: 401 },
        why: { status: 401, sent: 'key' },
      });
      expect(fetched.mock.calls[0][0]).toContain('claims/_table/members');
    });

    it('says so where the change was let in', async () => {
      expect(await line({ refused, may: null }, 400)).toMatchObject({
        key: 'writeOpen',
        light: 'open',
      });
    });

    it('is never made where it may write', async () => {
      expect(await line({ refused: null, may: 'claims' })).toMatchObject({
        key: 'mayWrite',
        params: { table: 'claims' },
      });
      expect(fetched).not.toHaveBeenCalled();
    });
  });

  it('leads on from a stop, and keeps the proof for whoever comes back', () => {
    const at = (minutes: number) => new Date(Date.now() - minutes * 60_000);
    control.stopOf.mockReturnValue(of({ at: at(9), actor: 'Noel' }));
    const test = (when: Date) =>
      jest.spyOn(TestBed.inject(DfCallsService), 'calls').mockReturnValue(
        of({
          rows: [
            {
              console: true,
              userId: null,
              verb: 'GET',
              table: 'claims',
              status: 403,
              outcome: 'refused',
              at: when,
            },
          ],
        } as never)
      );
    const back = (when: Date) => {
      test(when);
      const page = open({ isActive: false });
      page.callsListed = true;
      fixture.detectChanges();
      return page;
    };
    expect(back(at(5)).checkLine()).toMatchObject({
      key: 'refused',
      params: { status: 403 },
    });
    expect(control.call).not.toHaveBeenCalled();
    expect(byId('key-stop-steps').className).toContain('mat-primary');
    // One from before the stop proves nothing about it.
    expect(back(at(20)).checkLine()).toBeNull();
  });

  it('changes nothing when the answer is no', () => {
    control.stopAndWatch.mockReturnValue(EMPTY);
    const page = open();
    page.toggle();
    expect(control.call).not.toHaveBeenCalled();
    expect(page.busy()).toBe(false);
    expect(page.state()?.word).toBe('working');
  });

  const byId = (id: string) =>
    fixture.nativeElement.querySelector(`[data-testid="${id}"]`);

  it('says who stopped the key where that is recorded', () => {
    const stop = { at: new Date(), actor: 'Noel Hart', note: 'New app soon' };
    control.stopOf.mockReturnValue(of(stop));
    expect(open().stoppedBy()).toBeNull();
    expect(control.stopOf).not.toHaveBeenCalled();
    expect(open({ isActive: false }).stoppedBy()).toMatchObject({
      key: 'person',
      params: { name: 'Noel Hart' },
    });
    expect(byId('key-stopped-by')).not.toBeNull();
    expect(byId('key-stop-note').textContent).toBe('New app soon');
    // A new key in its place is for this page to make.
    control.start.mockReturnValue(of('replace'));
    const replace = jest.fn();
    fixture.componentInstance.replace.subscribe(replace);
    byId('key-toggle').click();
    expect(control.start.mock.calls[0][1]).toEqual({ replaced: false });
    expect(replace).toHaveBeenCalledTimes(1);
    expect(control.call).not.toHaveBeenCalled();
    control.stopOf.mockReturnValue(of(null));
    open({ isActive: false });
    expect(byId('key-stopped-by')).toBeNull();
  });

  it('forgets a test call once the key is another one', async () => {
    control.call.mockResolvedValue(403);
    const page = open({ isActive: false });
    await page.send(null);
    expect(page.checkLine()).not.toBeNull();
    const previousValue = page.app;
    page.app = { ...page.app, apiKey: 'new' };
    page.ngOnChanges({ app: { firstChange: false, previousValue } as any });
    expect(page.checkLine()).toBeNull();
  });

  it('leads from the old key to the new one', async () => {
    control.tryOld.mockResolvedValue(400);
    control.call.mockResolvedValue(200);
    control.start.mockReturnValue(of(undefined));
    const page = open({ isActive: false, apiKey: 'new' });
    await page.showReplaced('old', page.app);
    fixture.detectChanges();
    expect(control.tryOld).toHaveBeenCalledTimes(1);
    expect(control.tryOld).toHaveBeenCalledWith('old', 'claims/_table/claims');
    expect(page.oldLine()).toEqual({ key: 'refused', light: 'ok' });
    expect(control.call).not.toHaveBeenCalled();
    expect(byId('key-check')).toBeNull();
    const handOver = jest.fn();
    page.handOver.subscribe(handOver);
    // One press starts it, tries it and hands it over.
    byId('key-toggle').click();
    expect(handOver).toHaveBeenCalledWith(true);
    await Promise.resolve();
    expect(page.checkLine()).toMatchObject({ key: 'answered' });
    page.noteCopied();
    expect(page.replaced()?.copied).toBe(true);
  });

  it('leaves the answer to a test call to its button', async () => {
    control.call.mockResolvedValue(200);
    const page = open();
    await page.send('claims/_table/claims', true);
    fixture.detectChanges();
    expect(page.testLine()).toMatchObject({ key: 'answered', light: 'ok' });
    expect(
      fixture.nativeElement.querySelector('[data-testid="key-check"]')
    ).toBeNull();
    await page.send('claims/_table/claims');
    expect(page.testLine()).toBeNull();
  });

  it('tries nothing without a call that must work', async () => {
    const page = open();
    page.sample = null;
    await page.showReplaced('old', page.app);
    expect(control.tryOld).not.toHaveBeenCalled();
    expect(page.oldLine()?.key).toBe('untried');
  });

  it('says so when the old key still gets an answer', async () => {
    control.tryOld.mockResolvedValue(200);
    control.call.mockResolvedValue(200);
    const page = open();
    await page.showReplaced('old', page.app);
    expect(page.oldLine()).toEqual({ key: 'answered', light: 'open' });
    expect(page.checkLine()).toMatchObject({ key: 'answered' });
  });

  it('leaves refused calls to the list of calls where there is one', () => {
    shown = { ...caller, lastDeniedAt: new Date() };
    const said = {
      counts: new Map([
        [4, { calls: 9, ok: 4, rows: 30, refused: 5, tests: 2 }],
      ]),
      atLeast: false,
      tests: 'all',
      last: new Map([[4, new Date()]]),
      denied: new Map([[4, new Date()]]),
      from: new Date(0),
      known: 'today 08:00',
      since: '',
    };
    keyCalls.read.mockReturnValue(of({ ...said, look: new Set() }));
    const page = open();
    const panel = () =>
      fixture.nativeElement.querySelector('[data-testid="key-refusal"]');
    // Not before it is known, or it would come and go.
    expect(panel()).toBeNull();
    page.callsListed = true;
    fixture.detectChanges();
    expect(panel()).toBeNull();
    expect(page.state()).toEqual({ word: 'partly', light: 'ok' });
    const figure = (id: string) =>
      fixture.nativeElement.querySelector(`[data-testid="key-${id}-count"]`);
    expect(figure('calls').textContent).toBe('9');
    expect(figure('tests').textContent).toBe('2');
    expect(figure('tests').getAttribute('href')).toBe(
      '/activity?key=4&tests=1'
    );
    keyCalls.read.mockReturnValue(of({ ...said, look: new Set([4]) }));
    page.readLog();
    expect(page.state()).toEqual({ word: 'refused', light: 'open' });
    page.callsListed = false;
    fixture.detectChanges();
    expect(panel()).not.toBeNull();
    expect(page.state()).toEqual({ word: 'refused', light: 'open' });
  });

  it.each(['apis', 'tables'] as const)(
    'adds nothing where the %s could not be read, and says so',
    what => {
      const lookup = TestBed.inject(DfApiLookupService);
      const refuse = () => throwError(() => new Error('403'));
      if (what === 'apis')
        jest.spyOn(lookup, 'apis').mockImplementation(refuse);
      else jest.spyOn(lookup, 'paths').mockImplementation(refuse);
      const refusal = TestBed.createComponent(DfKeyRefusalComponent);
      const block = refusal.componentInstance;
      block.caller = caller;
      refusal.detectChanges();
      const get = (id: string) =>
        refusal.nativeElement.querySelector(`[data-testid="${id}"]`);
      expect(block.failed()).toBe(what);
      expect(get('key-refusal-failed').textContent).toContain(
        `apps.refused.failed.${what}`
      );
      expect(get('key-refusal-add')).toBeNull();
      // Another API may answer.
      expect(!!get('key-refusal-api')).toBe(what === 'tables');
      block.add();
      expect(role.patch).not.toHaveBeenCalled();
    }
  );

  it('tells limits that could not be read from those still to come', () => {
    const limits = (all: () => Observable<Caller[]>) => {
      jest
        .spyOn(TestBed.inject(DfCallersService), 'all')
        .mockImplementation(all);
      return open().limits();
    };
    expect(limits(() => NEVER)).toBeNull();
    expect(limits(() => throwError(() => new Error('403')))).toBeUndefined();
    shown = { ...caller, limits: [] };
    expect(limits(() => of([shown]))).toEqual([]);
  });

  it('gives no end for the old key where that could not be read', () => {
    const oldKeyUntil = new Date(Date.now() + 86_400_000)
      .toISOString()
      .slice(0, 19)
      .replace('T', ' ');
    control.oldKeys.mockReturnValue(of([]));
    expect(open({ oldKeyUntil }).oldUntil()).toBeUndefined();
    expect(open({ oldKeyUntil: null }).oldUntil()).toBeNull();
  });

  it('adds the chosen table to the role, and only when asked', () => {
    shown = { ...caller, lastDeniedAt: new Date() };
    role.get.mockReturnValue(
      of({
        roleServiceAccessByRoleId: [
          {
            id: 5,
            serviceId: 10,
            component: '_table/claims/*',
            verbMask: 1,
            requestorMask: 1,
          },
        ],
      })
    );
    role.patch.mockReturnValue(of({}));
    const refusal = TestBed.createComponent(DfKeyRefusalComponent);
    const block = refusal.componentInstance;
    block.caller = shown;
    refusal.detectChanges();
    TestBed.inject(HttpTestingController)
      .expectOne(req => req.url.endsWith('/system/statistics/daily'))
      .flush({
        resource: [{ serviceName: 'claims', status: 401, value: 2 }],
      });
    expect(block.refusedAt()).toBe('Claims');
    const fixed = jest.fn();
    block.fixed.subscribe(fixed);
    expect(block.missing()).toEqual(['members']);
    block.add();
    expect(role.patch).not.toHaveBeenCalled();
    block.table.set('members');
    block.add();
    expect(role.patch).toHaveBeenCalledWith(
      1,
      {
        roleServiceAccessByRoleId: [
          {
            serviceId: 10,
            requestorMask: 1,
            component: '_table/members/*',
            verbMask: 1,
          },
        ],
      },
      expect.anything()
    );
    expect(fixed).toHaveBeenCalledWith('claims/_table/members?limit=1');
  });

  it('leads to the new key until something calls with it', () => {
    const change = { id: 8, at: new Date(), actor: 'Noel', via: null };
    const none = { old: null, fresh: null };
    control.replacedOf.mockReturnValue(
      of({ change, called: false, tries: none })
    );
    const page = open();
    page.callsListed = true;
    fixture.detectChanges();
    const find = (id: string) =>
      fixture.nativeElement.querySelector(`[data-testid="${id}"]`);
    expect(find('key-replaced-by')).not.toBeNull();
    expect(find('key-replaced-old')).toBeNull();
    const handOver = jest.fn();
    page.handOver.subscribe(handOver);
    find('key-replaced-show').click();
    expect(handOver).toHaveBeenCalledWith(true);
    control.replacedOf.mockReturnValue(
      of({ change, called: true, tries: none })
    );
    page.readLog();
    fixture.detectChanges();
    expect(find('key-replaced')).toBeNull();
  });

  it('does not say that a stopped key is called for a test alone', () => {
    const read = (denied: Map<number, Date>) => {
      keyCalls.read.mockReturnValue(
        of({
          counts: new Map(),
          atLeast: false,
          tests: 'all',
          last: new Map(),
          denied,
          from: new Date(0),
          known: 'yesterday',
          since: '',
          look: new Set(),
        })
      );
      shown = { ...caller, active: false, lastDeniedAt: new Date() };
      const page = open({ isActive: false });
      page.callsListed = true;
      return page.state()?.word;
    };
    expect(read(new Map())).toBe('stopped');
    expect(read(new Map([[4, new Date()]]))).toBe('stoppedCalled');
  });

  it('starts a copy that nobody has used, and hands it over', () => {
    shown = {
      ...caller,
      active: false,
      calls: 0,
      lastUsedAt: null,
      neverUsed: true,
    } as unknown as Caller;
    control.start.mockReturnValue(of('start'));
    const page = open({ isActive: false });
    fixture.detectChanges();
    const find = (id: string) =>
      fixture.nativeElement.querySelector(`[data-testid="${id}"]`);
    expect(find('key-leaked')).toBeNull();
    expect(find('key-watch')).toBeNull();
    expect(find('key-toggle').textContent).toContain('startAndHandOver');
    const handOver = jest.fn();
    page.handOver.subscribe(handOver);
    find('key-toggle').click();
    expect(handOver).toHaveBeenCalledWith(true);
  });

  it('starts the new key as the next step only if it was made stopped', () => {
    const at = (minutes: number) => new Date(Date.now() - minutes * 60_000);
    const change = { id: 8, at: at(5), actor: 'Noel', via: null };
    const tries = { old: null, fresh: { status: 200, at: at(5) } };
    control.replacedOf.mockReturnValue(of({ change, called: false, tries }));
    const show = (stoppedAt: Date) => {
      control.stopOf.mockReturnValue(of({ at: stoppedAt, actor: 'Noel' }));
      const page = open({ isActive: false });
      page.callsListed = true;
      fixture.detectChanges();
      return page;
    };
    const before = show(at(9));
    expect(before.startsNext()).toBe(true);
    expect(byId('key-leaked')).toBeNull();
    const after = show(at(1));
    expect(after.startsNext()).toBe(false);
    expect(byId('key-leaked')).not.toBeNull();
    // It was answered while it was on, which says nothing about now.
    expect(after.newLine()).toBeNull();
    control.start.mockReturnValue(EMPTY);
    after.toggle();
    expect(control.start.mock.calls[0][1]).toEqual({ replaced: false });
  });

  it('keeps the proof of both tries for a week', () => {
    const tries = {
      old: { status: 400, at: new Date() },
      fresh: { status: 200, at: new Date() },
    };
    const change = { id: 8, at: new Date(), actor: 'Noel', via: null };
    control.replacedOf.mockReturnValue(of({ change, called: true, tries }));
    const page = open();
    page.callsListed = true;
    fixture.detectChanges();
    expect(page.oldLine()).toEqual({ key: 'refused', light: 'ok' });
    expect(page.newLine()).toMatchObject({ key: 'answered', light: 'ok' });
    expect(byId('key-replaced-old')).not.toBeNull();
    expect(byId('key-replaced-new')).not.toBeNull();
    // Nothing is left to do.
    expect(byId('key-replaced-show')).toBeNull();
    expect(byId('key-toggle')).not.toBeNull();
    const long = { ...change, at: new Date(Date.now() - 8 * 86_400_000) };
    control.replacedOf.mockReturnValue(
      of({ change: long, called: true, tries })
    );
    page.readLog();
    fixture.detectChanges();
    expect(byId('key-replaced')).toBeNull();
  });

  it('shows no count of calls beside tests alone', () => {
    keyCalls.read.mockReturnValue(
      of({
        counts: new Map([
          [4, { calls: 0, refused: 0, tests: 2, tested: true }],
        ]),
        atLeast: false,
        tests: 'all',
        last: new Map(),
        denied: new Map(),
        from: new Date(0),
        known: 'today 08:00',
        since: '',
        look: new Set(),
      })
    );
    const page = open();
    page.callsListed = true;
    fixture.detectChanges();
    expect(page.state()?.word).toBe('tested');
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[data-testid="key-calls-count"]')).toBeNull();
    // The tests are listed under Calls, once.
    expect(el.querySelector('[data-testid="key-facts"]')).toBeNull();
  });

  it('shows the old key until it ends, and asks for it only then', () => {
    open();
    expect(control.oldKeys).not.toHaveBeenCalled();
    control.oldKeys.mockReturnValue(
      of([
        {
          id: 1,
          works: true,
          ended: false,
          endsAt: new Date(Date.now() + 86_400_000),
          lastAt: new Date(),
          from: '10.0.0.9',
          newAt: new Date(),
        },
      ])
    );
    const page = open({ oldKeyUntil: '2026-12-27 10:35:26' });
    const at = (id: string) =>
      fixture.nativeElement.querySelector(`[data-testid="${id}"]`);
    expect(page.oldLines()?.light).toBe('warn');
    expect(at('key-old').textContent).toContain('apps.old.on');
    expect(at('key-old-end')).not.toBeNull();
    expect(at('key-new-called')).not.toBeNull();
  });

  it('leaves out an old key that ended before the last replacement', () => {
    const at = new Date();
    control.oldKeys.mockReturnValue(
      of([
        {
          id: 1,
          works: false,
          ended: true,
          replacedAt: new Date(at.getTime() - 60_000),
          endsAt: new Date(at.getTime() - 30_000),
          lastAt: null,
          from: '',
          newAt: new Date(at.getTime() - 40_000),
        },
      ])
    );
    control.replacedOf.mockReturnValue(
      of({
        change: { id: 9, at, actor: 'Noel', via: null },
        called: false,
        tries: { old: null, fresh: null },
      })
    );
    const page = open({ oldKeyUntil: '2026-12-26 10:35:26' });
    expect(page.oldLines()).not.toBeNull();
    page.callsListed = true;
    fixture.detectChanges();
    expect(page.oldLines()).toBeNull();
  });

  it('calls a key working only once somebody has looked', () => {
    TestBed.overrideProvider(DfCallersService, {
      useValue: { all: () => EMPTY, watch: () => EMPTY },
    });
    expect(open().state()).toBeNull();
  });
});
