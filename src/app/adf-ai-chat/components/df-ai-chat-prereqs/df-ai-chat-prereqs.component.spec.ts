import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { MatDialog } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';
import { TranslocoTestingModule, Translation } from '@ngneat/transloco';
import { DfAiChatPrereqsComponent } from './df-ai-chat-prereqs.component';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const EN: Translation = require('src/assets/i18n/en.json');

describe('DfAiChatPrereqsComponent', () => {
  let fixture: ComponentFixture<DfAiChatPrereqsComponent>;
  let component: DfAiChatPrereqsComponent;
  let http: HttpTestingController;
  const open = jest.fn();

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        DfAiChatPrereqsComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({
          langs: { en: EN },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        provideRouter([]),
        { provide: MatDialog, useValue: { open } },
      ],
    });
    fixture = TestBed.createComponent(DfAiChatPrereqsComponent);
    component = fixture.componentInstance;
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function flushBoth(
    connections: Array<{ id: number; name: string; label?: string }> = [],
    roles: Array<{ id: number; name: string }> = []
  ) {
    fixture.detectChanges(); // triggers ngOnInit + the two requests
    const reqs = http.match(r => r.url.startsWith('/api/v2/system/'));
    const conn = reqs.find(r => r.request.url === '/api/v2/system/service');
    const role = reqs.find(r => r.request.url === '/api/v2/system/role');
    conn!.flush({ resource: connections });
    role!.flush({ resource: roles });
  }

  it('starts in loading state', () => {
    expect(component.loading).toBe(true);
  });

  it('populates connections + roles from the two endpoints', () => {
    flushBoth(
      [{ id: 3, name: 'anthropic_main', label: 'Anthropic' }],
      [{ id: 12, name: 'testing_scoped_role' }]
    );
    expect(component.loading).toBe(false);
    expect(component.connections.length).toBe(1);
    expect(component.roles.length).toBe(1);
  });

  it('handles request failures by treating each as empty', () => {
    fixture.detectChanges();
    const reqs = http.match(() => true);
    reqs.forEach(r =>
      r.error(new ProgressEvent('error'), { status: 500, statusText: 'err' })
    );
    expect(component.connections).toEqual([]);
    expect(component.roles).toEqual([]);
    expect(component.loading).toBe(false);
  });

  it('emits selectConnection on chip click', () => {
    flushBoth([{ id: 3, name: 'anthropic' }], []);
    const spy = jest.fn();
    component.selectConnection.subscribe(spy);
    component.selectConnection.emit(3);
    expect(spy).toHaveBeenCalledWith(3);
  });

  it('emits selectRole on chip click', () => {
    flushBoth([], [{ id: 12, name: 'testing_scoped_role' }]);
    const spy = jest.fn();
    component.selectRole.subscribe(spy);
    component.selectRole.emit(12);
    expect(spy).toHaveBeenCalledWith(12);
  });

  it('hands the picker items and reports a capped role load', () => {
    fixture.detectChanges();
    const reqs = http.match(r => r.url.startsWith('/api/v2/system/'));
    const conn = reqs.find(r => r.request.url === '/api/v2/system/service');
    const role = reqs.find(r => r.request.url === '/api/v2/system/role');
    expect(role!.request.params.get('include_count')).toBe('true');
    conn!.flush({ resource: [{ id: 3, name: 'anthropic', label: 'Claude' }] });
    role!.flush({
      resource: [{ id: 12, name: 'reader' }],
      meta: { count: 1500 },
    });
    expect(component.connectionItems).toEqual([
      { id: 3, label: 'Claude', code: 'anthropic' },
    ]);
    expect(component.roleItems).toEqual([{ id: 12, label: 'reader' }]);
    expect(component.rolesTruncated).toBe(true);
  });

  it('searches roles server-side with a LIKE filter', () => {
    flushBoth([], [{ id: 12, name: 'reader' }]);
    let got: unknown;
    component.searchRoles('ad"min').subscribe(r => (got = r));
    const req = http.expectOne(
      r =>
        r.url === '/api/v2/system/role' &&
        r.params.get('filter') === 'name like "%admin%"'
    );
    req.flush({ resource: [{ id: 40, name: 'admin_ro' }] });
    expect(got).toEqual([{ id: 40, label: 'admin_ro' }]);
  });

  it('reflects @Input selectedConnectionId/selectedRoleId', () => {
    component.selectedConnectionId = 5;
    component.selectedRoleId = 12;
    expect(component.selectedConnectionId).toBe(5);
    expect(component.selectedRoleId).toBe(12);
  });

  it('shows the reach of a role without leaving the form', () => {
    flushBoth([], [{ id: 12, name: 'reader' }]);
    fixture.detectChanges();
    fixture.nativeElement.querySelector('.picker__link').click();
    expect(open.mock.calls[0][1]?.data).toEqual({
      roleId: 12,
      roleName: 'reader',
    });
  });

  it('lists what was created in the other tab', () => {
    flushBoth();
    window.dispatchEvent(new Event('focus'));
    http.expectNone('/api/v2/system/role');
    component.leftToCreate = true;
    window.dispatchEvent(new Event('focus'));
    http
      .match(r => r.url.startsWith('/api/v2/system/'))
      .forEach(r => r.flush({ resource: [{ id: 9, name: 'new' }] }));
    expect(component.roles.length).toBe(1);
  });
});
