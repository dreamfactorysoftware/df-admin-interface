import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { NEVER, of, throwError } from 'rxjs';
import { DfAiAgentsService } from 'src/app/shared/access/df-ai-agents.service';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { APP_SERVICE_TOKEN } from 'src/app/shared/constants/tokens';
import { DfCallsService } from 'src/app/shared/calls/df-calls.service';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { ownCalls } from 'src/app/shared/live/own-calls';
import { DfRehearsalService } from 'src/app/shared/rehearsal/df-rehearsal.service';
import {
  aCaller,
  aRehearsal,
} from 'src/app/shared/rehearsal/rehearsal.fixture';
import { AppType } from 'src/app/shared/types/apps';
import { DfApiLookupService } from 'src/app/shared/components/df-scope-map/api-lookup.service';
import { RoleAloneService } from 'src/app/adf-services/delete-question/role-alone.service';
import { DfKeyCallsService } from '../df-manage-apps/key-calls.service';
import { DfKeyControlService } from './df-key-control.service';
import { DfRoleCopyService } from './df-role-copy.service';

const key = { id: 4, name: 'Dashboard', apiKey: 'abc' };

describe('DfKeyControlService', () => {
  const patch = jest.fn();
  const get = jest.fn();
  const getAll = jest.fn();
  const create = jest.fn();
  const open = jest.fn();
  const all = jest.fn();
  const changes = jest.fn();
  const summary = jest.fn();
  const calls = jest.fn();
  const read = jest.fn();
  const remove = jest.fn();
  const apis = () => of([{ name: 'claims', label: 'Claims' }]);
  const alone = { of: jest.fn(), remove: jest.fn() };
  const openSnackBar = jest.fn();
  const agents = jest.fn();
  const rehearse = jest.fn();
  const role = {
    read: jest.fn(),
    create: jest.fn(),
    remove: jest.fn(),
    maskColumns: jest.fn(),
  };
  let service: DfKeyControlService;

  beforeEach(() => {
    [patch, open, all, create, ...Object.values(role)].forEach(mock =>
      mock.mockReset()
    );
    // A server that cannot rehearse.
    rehearse.mockReset().mockReturnValue(of(null));
    agents.mockReset().mockReturnValue(of([]));
    changes.mockReset().mockReturnValue(of(null));
    calls.mockReset().mockReturnValue(of(null));
    read.mockReset().mockReturnValue(of(null));
    remove.mockReset().mockReturnValue(of({}));
    alone.of.mockReset().mockReturnValue(of(new Map()));
    alone.remove.mockReset().mockReturnValue(of(true));
    openSnackBar.mockReset();
    summary.mockReset().mockReturnValue(of(null));
    patch.mockReturnValue(of({ id: 4 }));
    all.mockReturnValue(
      of([{ keyId: 4, topServices: [{ service: 'claims', requests: 7 }] }])
    );
    TestBed.configureTestingModule({
      imports: [
        HttpClientTestingModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        {
          provide: APP_SERVICE_TOKEN,
          useValue: { patch, get, getAll, create, delete: remove },
        },
        { provide: MatDialog, useValue: { open } },
        { provide: DfCallersService, useValue: { all } },
        { provide: DfAiAgentsService, useValue: { all: agents } },
        { provide: DfCallsService, useValue: { changes, summary, calls } },
        {
          provide: DfRehearsalService,
          useValue: { rehearse, now: () => '2026-12-27T10:00:00Z' },
        },
        { provide: DfKeyCallsService, useValue: { read } },
        { provide: RoleAloneService, useValue: alone },
        { provide: DfApiLookupService, useValue: { apis } },
        { provide: DfRoleCopyService, useValue: role },
        {
          provide: DfSnackbarService,
          useValue: { openError: jest.fn(), openSnackBar },
        },
      ],
    });
    service = TestBed.inject(DfKeyControlService);
  });
  const answer = (yes?: unknown) =>
    open.mockReturnValue({ afterClosed: () => of(yes) });

  it('names an agent of the key that was stopped by itself', () => {
    answer({ note: '' });
    agents.mockReturnValue(
      of([
        {
          kind: 'server',
          recordId: 9,
          name: 'Desk helper',
          path: '/ai/mcp/9',
          active: false,
          keyIds: [4],
        },
      ])
    );
    service.start(key, { replaced: true }).subscribe();
    expect(patch).toHaveBeenCalledTimes(1);
    expect(openSnackBar).toHaveBeenCalledWith(
      'en.apps.stop.agentsDown',
      'warning'
    );
  });

  it('stops after a yes, with the calls of the key in the question', () => {
    answer({ note: '' });
    const done = jest.fn();
    service.stop(key).subscribe(done);
    expect(open.mock.calls[0][1].data).toMatchObject({
      name: 'Dashboard',
      ownKey: false,
      canNote: false,
      use: { apis: [{ service: 'Claims', calls: 7 }] },
    });
    expect(patch).toHaveBeenCalledWith(
      4,
      { isActive: false },
      { snackbarSuccess: 'apps.stop.stopped' }
    );
    expect(done).toHaveBeenCalledTimes(1);
  });

  describe('where the server knows who calls', () => {
    it('asks with what it does to them, and says whose calls to watch', () => {
      rehearse.mockReturnValue(of(aRehearsal([aCaller({ columns: [] })])));
      answer({ note: '' });
      const done = jest.fn();
      service.stopAndWatch(key).subscribe(done);
      expect(open.mock.calls[0][1].data.change).toEqual({ stop: [4] });
      expect(done).toHaveBeenCalledWith({
        at: '2026-12-27T10:00:00Z',
        callers: [{ id: 'key|4', name: 'Dashboard' }],
      });
    });

    it('stops one that nobody calls with at once', () => {
      rehearse.mockReturnValue(
        of(aRehearsal([aCaller({ verdict: 'unused', columns: [] })]))
      );
      service.stop(key).subscribe();
      expect(open).not.toHaveBeenCalled();
      expect(patch.mock.calls[0][1]).toEqual({ isActive: false });
    });

    it('says how many calls the last 24 hours had', () => {
      rehearse.mockReturnValue(of(aRehearsal()));
      const row = { ok: 7, refused: 1, limited: 0, failed: 0, rows: 3 };
      summary.mockReturnValue(
        of({ rows: [{ ...row, service: 'claims' }], since: new Date(0) })
      );
      answer();
      service.stop(key).subscribe();
      expect(open.mock.calls[0][1].data.day).toBe('8');
      // Calls are recorded for a shorter time than that.
      summary.mockReturnValue(of({ rows: [], since: new Date() }));
      service.stop(key).subscribe();
      expect(open.mock.calls[1][1].data.day).toBeUndefined();
    });
  });

  it('sends the note along where the server keeps notes', () => {
    changes.mockReturnValue(of({ rows: [{ note: null }] }));
    answer({ note: 'New app soon' });
    service.stop(key).subscribe();
    expect(open.mock.calls[0][1].data.canNote).toBe(true);
    expect(patch.mock.calls[0][2].additionalParams).toEqual([
      { key: 'change_note', value: 'New app soon' },
    ]);
  });

  it('does nothing after a no', () => {
    answer();
    service.stop(key).subscribe();
    expect(patch).not.toHaveBeenCalled();
  });

  it('asks without the calls when they take too long', () => {
    jest.useFakeTimers();
    all.mockReturnValue(NEVER);
    answer();
    service.stop(key).subscribe();
    jest.advanceTimersByTime(2000);
    expect(open.mock.calls[0][1].data.use).toBeUndefined();
    jest.useRealTimers();
  });

  describe('a new key', () => {
    const app = { ...key, isActive: true, oldKeyUntil: null } as AppType;

    it('leaves the old one working for as long as was chosen', () => {
      const at = new Date();
      calls.mockReturnValue(of({ rows: [{ at, clientIp: '10.0.0.9' }] }));
      read.mockReturnValue(
        of({ counts: new Map([[4, { calls: 12 }]]), last: new Map() })
      );
      answer({ hours: 24 });
      const done = jest.fn();
      service.replace(app).subscribe(done);
      expect(open.mock.calls[0][1].data).toEqual({
        name: 'Dashboard',
        active: true,
        overlap: true,
        change: null,
        use: { lastAt: at, from: '10.0.0.9', calls: '12', unused: false },
      });
      const [id, body, options] = patch.mock.calls[0];
      expect([id, body.apiKey]).toEqual([
        4,
        expect.stringMatching(/^[0-9a-f]{64}$/),
      ]);
      expect(options.additionalParams).toEqual([
        { key: 'old_key_hours', value: 24 },
      ]);
      expect(done).toHaveBeenCalledWith({ apiKey: body.apiKey, hours: 24 });
    });

    it('does not count the calls of an earlier key with the same number', () => {
      all.mockReturnValue(
        of([{ keyId: 4, createdAt: new Date(), usageKnown: true }])
      );
      calls.mockReturnValue(
        of({ rows: [{ at: new Date(0), clientIp: '10.0.0.9' }] })
      );
      service.replace(app).subscribe();
      expect(open.mock.calls[0][1].data.use).toMatchObject({
        lastAt: null,
        from: '',
        unused: true,
      });
    });

    it('does not take a test for a call', () => {
      all.mockReturnValue(
        of([{ keyId: 4, lastUsedAt: new Date(), usageKnown: true }])
      );
      read.mockReturnValue(
        of({
          counts: new Map([[4, { calls: 0, tested: 1 }]]),
          last: new Map(),
          denied: new Map(),
          from: new Date(0),
        })
      );
      service.replace(app).subscribe();
      expect(open.mock.calls[0][1].data.use).toMatchObject({
        lastAt: null,
        unused: true,
      });
    });

    it('ends the old one at once on a server that knows no other way', () => {
      answer({ hours: 0 });
      service.replace({ ...app, oldKeyUntil: undefined }).subscribe();
      expect(open.mock.calls[0][1].data.overlap).toBe(false);
      expect(patch.mock.calls[0][2].additionalParams).toBeUndefined();
    });

    it('starts with it where the old one was stopped, and asks for no time', () => {
      answer({ hours: 0 });
      service.replace({ ...app, isActive: false }).subscribe();
      expect(open.mock.calls[0][1].data).toMatchObject({
        active: false,
        overlap: false,
      });
      expect(patch.mock.calls[0][1]).toEqual({
        apiKey: expect.any(String),
        isActive: true,
      });
    });

    it('can be the only one from now on', () => {
      const seen = jest.fn();
      service.endOldKey(4).subscribe(seen);
      const request = TestBed.inject(HttpTestingController).expectOne(r =>
        r.url.endsWith('/system/app/4/old_key')
      );
      expect([request.request.method, request.request.body]).toEqual([
        'PATCH',
        { hours: 0 },
      ]);
      request.flush({
        resource: [
          { id: 1, works: false, ended: true, endsAt: '2026-12-26 10:35:26' },
        ],
      });
      expect(seen.mock.calls[0][0][0]).toMatchObject({
        ended: true,
        endsAt: new Date('2026-12-26T10:35:26Z'),
        lastAt: null,
        newAt: null,
      });
    });
  });

  describe('a deleted key', () => {
    const role = { id: 2, name: 'Reader', limits: [] };

    it('takes its role along only when that was ticked', () => {
      answer({ role: null });
      service.delete({ ...key, active: true }).subscribe();
      expect(remove).toHaveBeenCalledWith(4, expect.anything());
      expect(alone.remove).not.toHaveBeenCalled();
      answer({ role });
      service.delete({ ...key, active: true }).subscribe();
      expect(alone.remove).toHaveBeenCalledWith(2);
      expect(openSnackBar).not.toHaveBeenCalled();
    });

    it('can be stopped instead, which deletes nothing', () => {
      answer({ stop: true, role: null });
      const done = jest.fn();
      service.delete({ ...key, active: true }).subscribe(done);
      expect(open.mock.calls[0][1].data.canStop).toBe(true);
      expect(remove).not.toHaveBeenCalled();
      expect(patch).toHaveBeenCalledWith(
        4,
        { isActive: false },
        { snackbarSuccess: 'apps.stop.stopped' }
      );
      expect(done).toHaveBeenCalledWith('stopped');
    });

    it('is not offered to be stopped again', () => {
      answer();
      service.delete({ ...key, active: false }).subscribe();
      expect(open.mock.calls[0][1].data.canStop).toBe(false);
    });

    it('names a role that is still there', () => {
      alone.remove.mockReturnValue(of(false));
      answer({ role });
      const done = jest.fn();
      service.delete({ ...key, active: true }).subscribe(done);
      expect(openSnackBar).toHaveBeenCalledWith(expect.any(String), 'error');
      expect(done).toHaveBeenCalledTimes(1);
    });
  });

  describe('a copy', () => {
    const app = { id: 4, name: 'Dashboard', roleId: 2, isActive: true };
    const source = { privateLookups: [], realValues: false };
    const copy = (choice: object) => {
      get.mockReturnValue(of({ ...app, apiKey: 'abc' }));
      getAll.mockReturnValue(of({ resource: [app] }));
      role.read.mockReturnValue(of(source));
      open.mockReturnValue({ afterClosed: () => of(choice) });
      const done = jest.fn();
      service.duplicate(4).subscribe({ next: done, error: () => undefined });
      return done;
    };

    it('has a key of its own and the same role', () => {
      create.mockReturnValue(of({ resource: [{ id: 9 }] }));
      const done = copy({ name: 'Copy', ownRole: false });
      expect(open.mock.calls[0][1].data).toMatchObject({
        name: 'Dashboard',
        names: ['Dashboard'],
        ownRole: source,
      });
      const [made] = create.mock.calls[0][0].resource;
      expect(made).toMatchObject({ name: 'Copy', role_id: 2 });
      expect(made.api_key).toMatch(/^[0-9a-f]{64}$/);
      expect(role.create).not.toHaveBeenCalled();
      expect(done).toHaveBeenCalledWith(9);
    });

    it('has a copy of the role when that was chosen', () => {
      role.create.mockReturnValue(of(7));
      create.mockReturnValue(of({ resource: [{ id: 9 }] }));
      role.maskColumns.mockReturnValue(of(null));
      copy({ name: 'Copy', ownRole: true, readOnly: true });
      expect(role.maskColumns).toHaveBeenCalledWith(source, 9);
      expect(role.create).toHaveBeenCalledWith(source, 'Copy', {
        readOnly: true,
      });
      expect(create.mock.calls[0][0].resource[0].role_id).toBe(7);
    });

    it('leaves nothing behind when the columns could not be masked', () => {
      role.create.mockReturnValue(of(7));
      role.remove.mockReturnValue(of(null));
      create.mockReturnValue(of({ resource: [{ id: 9 }] }));
      role.maskColumns.mockReturnValue(throwError(() => new Error('no')));
      const done = copy({ name: 'Copy', ownRole: true });
      expect(remove).toHaveBeenCalledWith(9, { errorHandling: 'silent' });
      expect(role.remove).toHaveBeenCalledWith(7);
      expect(done).not.toHaveBeenCalled();
    });

    it('leaves no role behind when the key could not be made', () => {
      role.create.mockReturnValue(of(7));
      role.remove.mockReturnValue(of(null));
      create.mockReturnValue(throwError(() => new Error('no')));
      const done = copy({ name: 'Copy', ownRole: true });
      expect(role.remove).toHaveBeenCalledWith(7);
      expect(done).not.toHaveBeenCalled();
    });
  });

  it('names the MCP servers that let the key in', () => {
    agents.mockReturnValue(
      of([
        { kind: 'server', name: 'Clinic agent', active: true, keyIds: [4] },
        { kind: 'server', name: 'Other', active: true, keyIds: [5] },
        { kind: 'server', name: 'Off', active: false, keyIds: [4] },
      ])
    );
    answer();
    service.stop(key).subscribe();
    expect(open.mock.calls[0][1].data.servers).toBe('Clinic agent');
  });

  it('reads how both keys were tried since the replacement', () => {
    const at = new Date();
    changes.mockReturnValue(
      of({
        rows: [
          { id: 8, at, action: 'changed', changes: [{ field: 'api_key' }] },
        ],
      })
    );
    calls.mockImplementation(({ console }) =>
      of({
        rows: console
          ? [
              { at, status: 200, outcome: 'ok', reason: null },
              { at, status: 400, outcome: 'refused', reason: 'old_key' },
            ]
          : // An app that still has the old key has not got the new one.
            [{ at, reason: 'old_key' }],
      })
    );
    const seen = jest.fn();
    service.replacedOf(4).subscribe(seen);
    expect(seen.mock.calls[0][0]).toMatchObject({
      called: false,
      tries: { old: { status: 400 }, fresh: { status: 200 } },
    });
  });

  it('says that the new key called only when the old ones were read', () => {
    const at = new Date();
    changes.mockReturnValue(
      of({
        rows: [
          { id: 8, at, action: 'changed', changes: [{ field: 'api_key' }] },
        ],
      })
    );
    calls.mockImplementation(({ console }) =>
      of({ rows: console ? [] : [{ at, reason: null }] })
    );
    const called = (status: number) => {
      const seen = jest.fn();
      service.replacedOf(4).subscribe(seen);
      const old = jest.fn();
      service.oldKeys(4).subscribe(old);
      TestBed.inject(HttpTestingController)
        .match(({ url }) => url.endsWith('/old_key'))
        .forEach(call => call.flush(null, { status, statusText: 'Refused' }));
      expect(old).toHaveBeenCalledWith([]);
      return seen.mock.calls[0][0]?.called;
    };
    expect(called(403)).toBeUndefined();
    expect(called(500)).toBeUndefined();
    // A server that does not know old keys.
    expect(called(404)).toBe(true);
  });

  it('starts without a question when nobody is known to have stopped it', () => {
    service.start(key).subscribe();
    expect(open).not.toHaveBeenCalled();
    expect(patch.mock.calls[0][1]).toEqual({ isActive: true });
  });

  it('asks once before it starts what somebody stopped', () => {
    const entry = {
      at: new Date(),
      actor: 'Noel Hart',
      action: 'changed',
      note: 'New app soon',
      changes: [{ field: 'is_active', old: true, new: false }],
    };
    changes.mockReturnValue(of({ rows: [entry] }));
    answer();
    service.start(key).subscribe();
    expect(open.mock.calls[0][1].data).toMatchObject({
      name: 'Dashboard',
      note: 'New app soon',
      by: { key: 'person', params: { name: 'Noel Hart' } },
    });
    expect(patch).not.toHaveBeenCalled();
    // Also without a note, and a new key can be the answer.
    changes.mockReturnValue(of({ rows: [{ ...entry, note: null }] }));
    answer('replace');
    const chosen = jest.fn();
    service.start(key).subscribe(chosen);
    expect(open).toHaveBeenCalledTimes(2);
    expect(chosen).toHaveBeenCalledWith('replace');
    expect(patch).not.toHaveBeenCalled();
    // It has a new key already.
    service.start(key, { replaced: true }).subscribe();
    expect(open).toHaveBeenCalledTimes(2);
    expect(patch).toHaveBeenCalledTimes(1);
  });

  it('calls with the key alone and notes it as a call of its own', async () => {
    const fetched = jest.fn().mockResolvedValue({ status: 403 });
    const before = globalThis.fetch;
    globalThis.fetch = fetched;
    expect(await service.call(key, null)).toBe(403);
    expect(fetched).toHaveBeenCalledWith(
      '/api/v2/api_docs',
      expect.objectContaining({
        headers: expect.objectContaining({
          'X-DreamFactory-API-Key': 'abc',
        }),
        credentials: 'omit',
      })
    );
    expect(ownCalls(4).refusedAt).not.toBeNull();
    fetched.mockRejectedValue(new Error('offline'));
    expect(await service.call(key, null)).toBeNull();
    globalThis.fetch = before;
  });
});
