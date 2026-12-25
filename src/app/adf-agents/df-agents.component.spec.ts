import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { UsageService } from '../adf-ai-usage/services/usage.service';
import { DfSnackbarService } from '../shared/services/df-snackbar.service';
import { DfAgentsComponent } from './df-agents.component';

const AGENT = {
  id: 7,
  name: 'claims-triage',
  description: null,
  ownerId: 2,
  roleId: 1,
  apiKey: 'abcdef0123456789wxyz',
  keyTtlHours: 4,
  keyIssuedAt: new Date().toISOString(),
  lastActiveAt: null,
  isActive: true,
};
const CALL = {
  id: 1,
  provider: 'p',
  model: 'm',
  input_tokens: 1,
  output_tokens: 1,
  cost_usd: 1,
  latency_ms: 1,
  created_at: '2026-01-01 00:00:00',
};

describe('DfAgentsComponent', () => {
  let fixture: ComponentFixture<DfAgentsComponent>;
  let component: DfAgentsComponent;
  let http: HttpTestingController;
  const usage = { loadAll: jest.fn() };
  const snackbar = { openSnackBar: jest.fn() };

  const el = () => fixture.nativeElement as HTMLElement;
  const isAgents = (r: { method: string; url: string }) =>
    r.method === 'GET' && r.url.startsWith('/api/v2/agents/agents');

  beforeEach(() => {
    jest.clearAllMocks();
    const names = new Map([[1, 'x']]);
    usage.loadAll.mockReturnValue(
      of({
        raw: {
          most_expensive_calls: [
            { ...CALL, status: 'ok' },
            { ...CALL, id: 2, status: 'error' },
          ],
        },
        services: names,
        users: names,
        roles: names,
        apps: names,
      })
    );
    TestBed.configureTestingModule({
      imports: [
        DfAgentsComponent,
        HttpClientTestingModule,
        RouterTestingModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        provideNoopAnimations(),
        { provide: UsageService, useValue: usage },
        { provide: DfSnackbarService, useValue: snackbar },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(DfAgentsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => fixture.destroy());

  /** Answers everything the page asked for. */
  function answer(
    agents: object[],
    users = [{ id: 2, name: 'Priya' }],
    alerts: object[] = []
  ): void {
    http
      .expectOne(r => r.url.includes('/system/role'))
      .flush({ resource: [{ id: 1, name: 'Claims analyst' }] });
    http
      .expectOne(r => r.url.includes('/system/user'))
      .flush({ resource: users });
    http.expectOne(isAgents).flush({ resource: agents });
    http
      .expectOne(r => r.url.includes('/requests'))
      .flush({
        resource: [
          { id: 1, agentId: 7, status: 'pending', requestedServices: ['crm'] },
          { id: 2, agentId: 7, status: 'denied' },
        ],
      });
    http.expectOne('/_internal/alerts/log').flush({ resource: alerts });
    fixture.detectChanges();
  }

  it('resolves names and counts requests per agent', () => {
    answer([AGENT]);
    expect(component.rows[0]).toMatchObject({
      role: 'Claims analyst',
      owner: 'Priya',
      state: 'active',
      requests: 2,
      maskedKey: 'abcdef…wxyz',
    });
    expect(component.pendingRequests).toHaveLength(1);
    expect(el().textContent).not.toContain(AGENT.apiKey);
  });

  it('names agent alerts in the words of the Alerts page', () => {
    answer([], undefined, [
      {
        id: 1,
        event_name: 'system.agent.access_requested',
        status: 'skipped',
        created_at: '2026-12-24T22:55:46.000000Z',
      },
      { id: 2, event_name: 'system.role.created', status: 'sent' },
    ]);
    expect(component.agentLog).toHaveLength(1);
    expect(el().textContent).toContain('Agent access requested');
    expect(el().textContent).toContain('Not sent');
    expect(el().querySelector('a[href="/alerts"]')).toBeTruthy();
  });

  it('asks for an owner before it sends a new agent', () => {
    answer(
      [],
      [
        { id: 2, name: 'Priya' },
        { id: 3, name: 'Tom' },
      ]
    );
    component.openNew();
    component.form.patchValue({ name: 'triage', roleId: 1 });
    component.save();
    http.expectNone(r => r.method === 'POST');
    expect(component.form.controls.ownerId.touched).toBe(true);

    component.form.patchValue({ ownerId: 3 });
    component.save();
    const post = http.expectOne(r => r.method === 'POST');
    expect(post.request.body.resource[0]).toEqual({
      name: 'triage',
      description: '',
      roleId: 1,
      ownerId: 3,
      keyTtlHours: 4,
    });
  });

  it('keeps the form and says why when the server refuses', () => {
    answer([AGENT]);
    component.startEdit(AGENT);
    component.form.patchValue({ name: 'renamed' });
    component.save();
    http
      .expectOne(r => r.method === 'PATCH')
      .flush(
        { error: { code: 400, message: 'Name is taken.' } },
        { status: 400, statusText: 'Bad Request' }
      );
    expect(component.editing).toBe(AGENT.id);
    expect(component.form.value.name).toBe('renamed');
    expect(component.formError).toContain('Name is taken.');
  });

  it('a failed refresh leaves the agents on screen', () => {
    answer([AGENT]);
    component.refresh();
    http
      .expectOne(isAgents)
      .flush(null, { status: 500, statusText: 'Server Error' });
    expect(component.rows).toHaveLength(1);
    expect(component.loadError).toBe('');
  });

  it('turning an agent off needs a yes; without one nothing is sent', () => {
    answer([AGENT]);
    const dialog = fixture.debugElement.injector.get(MatDialog);
    jest
      .spyOn(dialog, 'open')
      .mockReturnValue({ afterClosed: () => of(undefined) } as never);
    const source = { checked: false };
    component.toggleActive(AGENT, { checked: false, source } as never);
    expect(source.checked).toBe(true);
    http.expectNone(r => r.method === 'PATCH');
  });

  it('filters calls by outcome', () => {
    answer([]);
    component.setStatus('error');
    expect(component.filteredCalls.map(c => c.id)).toEqual([2]);
    component.setStatus('all');
    expect(component.filteredCalls).toHaveLength(2);
  });

  it('moves the focus to the next agent after a delete, then to Create agent', () => {
    jest.useFakeTimers();
    document.body.appendChild(el());
    answer([AGENT, { ...AGENT, id: 8 }]);
    const menu = () =>
      el().querySelector<HTMLElement>('[aria-haspopup="menu"]');
    const reload = (agents: object[]) => {
      menu()?.focus();
      component.refresh();
      http.expectOne(isAgents).flush({ resource: agents });
      fixture.detectChanges();
      jest.advanceTimersByTime(1);
    };
    reload([{ ...AGENT, id: 8 }]);
    expect(document.activeElement).toBe(menu());
    reload([]);
    expect(document.activeElement?.closest('df-empty-state')).toBeTruthy();
    jest.useRealTimers();
  });
});
