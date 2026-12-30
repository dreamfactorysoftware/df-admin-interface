import { HttpClient } from '@angular/common/http';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { FormControl, FormGroup } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { Observable, defer, of, throwError } from 'rxjs';
import { aCall } from 'src/app/shared/calls/calls-testing';
import type { Summary, Used } from 'src/app/shared/calls/calls.types';
import { DfRehearsalService } from 'src/app/shared/rehearsal/df-rehearsal.service';
import {
  aCaller,
  aRehearsal,
} from 'src/app/shared/rehearsal/rehearsal.fixture';
import { DfCallsService } from 'src/app/shared/calls/df-calls.service';
import { Rights } from '../role-effect';
import { DfRoleCallsService } from './df-role-calls.service';
import { DfRoleEffectComponent } from './df-role-effect.component';

const saved: Rights = {
  active: true,
  rows: [
    {
      service: 'claims',
      component: '_table/members/*',
      verbMask: 1,
      requestorMask: 1,
    },
  ],
};
const entry = (ok: number, table: string | null = 'members'): Used => ({
  appId: 4,
  caller: 'Claims dashboard',
  roleId: 7,
  service: 'claims',
  table,
  verb: 'GET',
  ok,
  refused: 0,
  limited: 0,
  failed: 0,
  rows: 0,
  lastAt: new Date(),
});
const call = aCall({
  table: 'members',
  resource: '_table/members',
  outcome: 'ok',
  reason: null,
});

describe('DfRoleEffectComponent', () => {
  const log = { summary: jest.fn(), calls: jest.fn(), collect: jest.fn() };
  let admins$: Observable<unknown>;
  let asked = 0;
  const http = {
    get: () =>
      defer(() => {
        asked++;
        return admins$;
      }),
  };
  let next: Rights;
  const rehearse = jest.fn();

  const open = (summary: Summary | null) => {
    log.summary.mockReturnValue(of(summary));
    log.collect.mockReturnValue(of({ rows: [call], before: null }));
    const fixture = TestBed.createComponent(DfRoleEffectComponent);
    const page = fixture.componentInstance;
    page.form = new FormGroup({ id: new FormControl(7) });
    page.saved = saved;
    next = saved;
    page.rights = () => next;
    page.access = () => next.rows;
    fixture.detectChanges();
    return page;
  };
  const change = (page: DfRoleEffectComponent, rights: Rights) => {
    next = rights;
    page.form.updateValueAndValidity();
    tick(300);
  };

  beforeEach(() => {
    jest.clearAllMocks();
    // An edition without a rehearsal.
    rehearse.mockReturnValue(of(null));
    admins$ = of({ resource: [{ id: 1 }] });
    asked = 0;
    TestBed.configureTestingModule({
      imports: [
        DfRoleEffectComponent,
        TranslocoTestingModule.forRoot({
          langs: { en: {}, 'rehearsal/en': { same: 'as today' } },
        }),
      ],
      providers: [
        DfRoleCallsService,
        { provide: DfCallsService, useValue: log },
        { provide: HttpClient, useValue: http },
        { provide: MatDialog, useValue: { open: jest.fn() } },
        { provide: DfRehearsalService, useValue: { rehearse } },
      ],
    });
  });

  it('follows the form and reads the calls once', fakeAsync(() => {
    const page = open({ rows: [entry(1)], truncated: false });
    expect(log.collect).not.toHaveBeenCalled();
    change(page, { active: true, rows: [] });
    expect(page.words()?.[0].key).toBe('roles.effect.refusedOne');
    change(page, saved);
    expect(page.words()).toBeNull();
    change(page, { ...saved, active: false });
    expect(page.words()?.[0].key).toBe('roles.effect.refusedOne');
    expect(log.collect).toHaveBeenCalledTimes(1);
  }));

  it('says at least where the totals are not complete', fakeAsync(() => {
    const page = open({ rows: [entry(1)], truncated: true });
    change(page, { active: true, rows: [] });
    expect(page.words()?.[0].key).toBe('roles.effect.atLeastOne');
  }));

  it('leaves out calls of an admin and asks once who is one', fakeAsync(() => {
    const page = open({ rows: [entry(2)], truncated: false });
    log.collect.mockReturnValue(
      of({ rows: [call, { ...call, userId: 1 }], before: null })
    );
    change(page, { active: true, rows: [] });
    expect(page.words()?.[0].params).toMatchObject({ count: '1' });
    change(page, { ...saved, active: false });
    expect(page.words()?.[0].params).toMatchObject({ count: '1' });
    expect(asked).toBe(1);
  }));

  it('does not ask who is an admin for calls of a key alone', fakeAsync(() => {
    const page = open({ rows: [entry(1)], truncated: false });
    change(page, { active: true, rows: [] });
    expect(page.words()).not.toBeNull();
    expect(asked).toBe(0);
  }));

  it('is not certain where the admins cannot be read', fakeAsync(() => {
    admins$ = throwError(() => new Error('no'));
    const page = open({ rows: [entry(1)], truncated: false });
    log.collect.mockReturnValue(
      of({ rows: [{ ...call, userId: 1 }], before: null })
    );
    change(page, { active: true, rows: [] });
    expect(page.words()?.map(({ key }) => key)).toEqual([
      'roles.effect.unsureOne',
      'roles.effect.why.admins',
    ]);
  }));

  it('asks the server where it can rehearse', fakeAsync(() => {
    const page = open({ rows: [entry(1)], truncated: false });
    const refused = aCaller({
      columns: [],
      why: [{ code: 'not_allowed', kinds: 1, calls: 5, table: 'members' }],
    });
    const agent = aCaller({
      kind: 'agent',
      id: 'mcp:1:key:4',
      name: 'Agent',
      verdict: 'not_known',
      columns: [],
      notKnown: [{ code: 'not_told_apart', kinds: null, calls: null }],
    });
    const answer = aRehearsal([refused, agent]);
    const said = jest.fn();
    page.rehearsed.subscribe(said);
    rehearse.mockReturnValue(of(answer));
    change(page, { active: true, rows: [] });
    expect(rehearse).toHaveBeenCalledWith({ role: { id: 7, access: [] } });
    // The agent is on record with its key, which is no news.
    expect(page.words()?.map(({ key }) => key)).toEqual([
      'roles.effect.program',
    ]);
    expect(page.words()?.[0].params?.['name']).toBe('Web');
    expect(said).toHaveBeenLastCalledWith(answer);
    expect(log.collect).not.toHaveBeenCalled();
    const dialog = jest
      .spyOn(page['dialog'], 'open')
      .mockReturnValue({} as never);
    page.show();
    expect(dialog.mock.calls[0][1]?.data).toEqual({
      role: { id: 7, access: [] },
    });
    // More than before concerns nobody.
    rehearse.mockReturnValue(of(aRehearsal([agent])));
    change(page, { ...saved, active: false });
    expect(page.words()).toBeNull();
  }));

  it('stays silent without a log', fakeAsync(() => {
    const page = open(null);
    change(page, { active: true, rows: [] });
    expect(page.words()).toBeNull();
    expect(log.collect).not.toHaveBeenCalled();
  }));

  it('reads table by table where one API has too many calls', fakeAsync(() => {
    const page = open({
      rows: [entry(5000), entry(3, null)],
      truncated: false,
    });
    log.collect.mockReturnValue(of({ rows: [call], before: 12 }));
    change(page, { active: true, rows: [] });
    expect(log.collect).toHaveBeenCalledTimes(2);
    expect(page.words()?.[0].key).toMatch(/atLeast/);
  }));
});
