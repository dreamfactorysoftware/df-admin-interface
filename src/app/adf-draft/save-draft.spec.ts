import {
  HttpClientTestingModule,
  HttpTestingController,
  TestRequest,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { DfRealValuesService } from '../shared/access/df-real-values.service';
import {
  bodyOf,
  emptyAccess,
  newCaller,
  withVerbs,
  withCall,
} from './draft-model';
import {
  DraftCheck,
  SCAN_CHANGED,
  SaveDraftService,
  Saved,
  ToSave,
} from './save-draft';
import { DfScanFirstService } from '../shared/access/df-scan-first.service';

const COLUMN = {
  id: 'shop.members.email',
  name: 'email',
  kind: 'email',
  stands: 'personal',
};

/** The server says in it when it was asked. */
const answered = (callsUntil: string, needsScan: boolean, gets = 'covered') =>
  ({
    rehearsal: { callsUntil, needsScan, version: callsUntil, callers: [] },
    newRoles: [
      {
        role: 'r1',
        columns: [{ service: 'shop', table: 'claims', column: 'name', gets }],
      },
    ],
  }) as unknown as DraftCheck['data'];
const CHECKED: DraftCheck = {
  ok: true,
  seen: 'abc',
  changes: [],
  hit: [],
  data: answered('10:00', true),
  missing: [],
  needs: [],
};

describe('making a draft live', () => {
  let http: HttpTestingController;
  let saving: SaveDraftService;
  let log: string[];
  let setValues: jest.Mock;
  const scanFirst = jest.fn();

  const caller = newCaller(1, {
    name: 'Dashboard',
    access: { shop: withVerbs(emptyAccess(), 'members', ['read']) },
    touched: ['shop'],
  });
  const toSave = (more: Partial<ToSave> = {}): ToSave => ({
    body: bodyOf(
      [caller],
      {
        tables: () => ['members', 'claims'],
        columns: () => [COLUMN] as never,
      },
      () => false
    ),
    callers: [caller],
    checked: CHECKED,
    ask: null,
    serverNames: {},
    ...more,
  });

  beforeEach(() => {
    log = [];
    setValues = jest.fn(() => {
      log.push('cover');
      return of(null);
    });
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        { provide: DfScanFirstService, useValue: { ask: scanFirst } },
        {
          provide: DfRealValuesService,
          useValue: { set: setValues, read: () => of(null) },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    saving = TestBed.inject(SaveDraftService);
  });

  const next = (part: string): TestRequest => {
    const request = http.expectOne(({ url }) => url.includes(part));
    log.push(`${request.request.method} ${part}`);
    return request;
  };

  it('sends what is said of it, and knows whether it was kept', () => {
    const done = jest.fn();
    const notes = [{ about: 'leaves' as const, text: 'Members.' }];
    saving.save(toSave({ notes })).subscribe(done);
    const request = next('/rule_draft/apply');
    expect(request.request.body.notes).toEqual(notes);
    request.flush({
      changeId: 'one',
      made: { r1: {}, k1: {} },
      notesKept: true,
    });
    expect(done.mock.calls[0][0]).toMatchObject({ notesKept: true });
    // Left out, the server takes those of the kept draft.
    saving.save(toSave()).subscribe(done);
    const other = next('/rule_draft/apply');
    expect(other.request.body).not.toHaveProperty('notes');
    other.flush({ changeId: 'two', made: { r1: {}, k1: {} } });
    expect(done.mock.calls[1][0]).toMatchObject({ notesKept: false });
  });

  describe('on a server where nothing was scanned', () => {
    const start = () => {
      const done = jest.fn();
      const failed = jest.fn();
      saving.save(toSave()).subscribe({ next: done, error: failed });
      next('/rule_draft/apply').flush(
        {
          error: {
            code: 409,
            message: 'Scan your databases before masking anybody.',
          },
        },
        { status: 409, statusText: 'Conflict' }
      );
      return { done, failed };
    };

    it('goes on saving after the scan', () => {
      scanFirst.mockReturnValue(of(true));
      const { done } = start();
      expect(scanFirst).toHaveBeenLastCalledWith(['shop']);
      next('/rule_draft/check').flush({
        ...CHECKED,
        seen: 'def',
        data: answered('10:01', false),
      });
      const request = next('/rule_draft/apply');
      expect(request.request.body.seen).toBe('def');
      request.flush({ changeId: 'one', made: { r1: {}, k1: {} } });
      expect(done).toHaveBeenCalled();
    });

    it('saves nothing that was not on the page', () => {
      scanFirst.mockReturnValue(of(true));
      const { failed } = start();
      next('/rule_draft/check').flush({
        ...CHECKED,
        hit: [{ caller: 'key:1', service: 'shop', table: null, loses: 'r' }],
      });
      http.expectNone(({ url }) => url.includes('/rule_draft/apply'));
      expect(failed.mock.calls[0][0].message).toBe(SCAN_CHANGED);
    });

    it('saves nothing when a column would come differently', () => {
      scanFirst.mockReturnValue(of(true));
      const { failed } = start();
      next('/rule_draft/check').flush({
        ...CHECKED,
        data: answered('10:01', false, 'real'),
      });
      http.expectNone(({ url }) => url.includes('/rule_draft/apply'));
      expect(failed.mock.calls[0][0].message).toBe(SCAN_CHANGED);
    });

    it('says what the server said when nobody wants a scan', () => {
      scanFirst.mockReturnValue(of(false));
      const { failed } = start();
      http.expectNone(({ url }) => url.includes('/rule_draft/check'));
      expect(failed.mock.calls[0][0].status).toBe(409);
    });
  });

  it('names the columns that came with the scan, and minds nothing else', () => {
    const said = (column: string, gets: string, undecided = false) => ({
      role: 'r1',
      service: 'shop',
      table: 'claims',
      column,
      gets,
      choices: [],
      undecided,
      decided: gets === 'held',
    });
    const after = (columns: object[], rehearsal: object = {}) =>
      ({
        ...CHECKED,
        data: { rehearsal, newRoles: [], columns },
      }) as unknown as DraftCheck;
    const run = (now: DraftCheck) => {
      scanFirst.mockReturnValue(of(true));
      const failed = jest.fn();
      saving
        .save(toSave({ checked: after([said('name', 'covered')]) }))
        .subscribe({ error: failed });
      next('/rule_draft/apply').flush(
        {
          error: {
            code: 409,
            message: 'Scan your databases before masking anybody.',
          },
        },
        { status: 409, statusText: 'Conflict' }
      );
      next('/rule_draft/check').flush(now);
      return failed;
    };
    const other = run(
      after([said('name', 'covered'), said('born', 'real', true)])
    );
    expect(other.mock.calls[0][0].columns).toEqual(['claims.born']);
    // Other tables and the calls of others are not in the draft.
    run(after([said('name', 'covered')], { callers: [{ name: 'Batch' }] }));
    next('/rule_draft/apply');
  });

  it('sends all of it at once, with what the check has seen', () => {
    saving.save(toSave()).subscribe();
    const { request } = next('rule_draft/apply');
    expect(request.body).toMatchObject({ seen: 'abc' });
    expect(request.body).not.toHaveProperty('kept');
  });

  it('says which kept draft is live with it', () => {
    saving.save(toSave({ kept: 'a1' })).subscribe();
    const { request } = next('rule_draft/apply');
    expect(request.body).toMatchObject({ seen: 'abc', kept: 'a1' });
  });

  it('covers first and lets the key work last on a server without drafts', () => {
    let saved: Saved | undefined;
    saving.save(toSave({ checked: null })).subscribe(one => (saved = one));
    next('system/service').flush({ resource: [{ id: 4, name: 'shop' }] });
    next('system/role').flush({ resource: [{ id: 7 }] });
    const made = next('system/app');
    expect(made.request.body.resource[0]).toMatchObject({
      roleId: 7,
      isActive: false,
    });
    made.flush({ resource: [{ id: 9 }] });
    const key = next('system/app/9');
    expect(key.request.body).toEqual({ isActive: true });
    key.flush({});
    expect(log).toEqual([
      'GET system/service',
      'POST system/role',
      'POST system/app',
      'cover',
      'PATCH system/app/9',
    ]);
    expect(saved?.made).toEqual([{ ref: 1, role: 7, key: 9 }]);
    expect(saved?.failed).toEqual([]);
  });

  it('leaves nothing behind when the columns cannot be covered', () => {
    setValues.mockReturnValue(throwError(() => new Error('no')));
    const failed = jest.fn();
    saving.save(toSave({ checked: null })).subscribe({ error: failed });
    next('system/service').flush({ resource: [{ id: 4, name: 'shop' }] });
    next('system/role').flush({ resource: [{ id: 7 }] });
    next('system/app').flush({ resource: [{ id: 9 }] });
    next('system/app/9').flush({});
    next('system/role/7').flush({});
    expect(log.slice(-2)).toEqual([
      'DELETE system/app/9',
      'DELETE system/role/7',
    ]);
    expect(failed).toHaveBeenCalled();
  });

  it('says who was made and who was not when it stops on the way', () => {
    const second = { ...caller, ref: 2, name: 'Batch' };
    const more = { ...toSave(), checked: null, callers: [caller, second] };
    let saved: Saved | undefined;
    saving.save(more).subscribe(one => (saved = one));
    next('system/service').flush({ resource: [{ id: 4, name: 'shop' }] });
    next('system/role').flush({ resource: [{ id: 7 }] });
    next('system/app').flush({ resource: [{ id: 9 }] });
    next('system/app/9').flush({});
    next('system/role').flush('', { status: 500, statusText: 'No' });
    expect(saved?.made.map(({ key }) => key)).toEqual([9]);
    expect(saved?.notMade).toEqual(['Batch']);
  });

  it('makes a server that can run what an agent may call', () => {
    const made = (access: ToSave['callers'][0]['access'][string]) => {
      let server: Record<string, unknown> = {};
      saving
        .agentServer(
          newCaller(1, {
            name: 'Bot',
            kind: 'agent',
            access: { shop: access },
          }),
          { role: { id: 7 }, key: { id: 9 } } as never,
          'bot',
          null
        )
        .subscribe({ error: () => undefined });
      const request = http.expectOne(({ method }) => method === 'POST');
      server = request.request.body.resource[0].config;
      request.flush('', { status: 500, statusText: 'No' });
      return server['allowWrites'];
    };
    const reads = withVerbs(emptyAccess(), 'members', ['read']);
    expect(made(reads)).toBe(false);
    expect(made(withCall(reads, 'shop', 'close_month', true))).toBe(true);
  });

  it('keeps the access when a later step fails, and does only that again', () => {
    const ask = {
      contactId: 3,
      service: 'shop',
      columns: ['members.plan'],
      whatFor: '',
      name: false,
      send: false,
    };
    let saved: Saved | undefined;
    saving.save(toSave({ ask })).subscribe(one => (saved = one));
    next('rule_draft/apply').flush({
      changeId: 'c1',
      made: { [`r1`]: { roleId: 7 }, [`k1`]: { appId: 9 } },
    });
    next('data_decision').flush('', { status: 500, statusText: 'No' });
    expect(saved?.failed).toEqual(['question']);

    saving.again(saved as Saved, 'question').subscribe(one => (saved = one));
    next('data_decision').flush({
      id: 5,
      answerBy: '2026-01-09',
      mailed: false,
      link: { token: 't' },
    });
    expect(saved?.failed).toEqual([]);
    expect(saved?.question?.id).toBe(5);
    http.verify();
  });
});
