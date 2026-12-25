import {
  ComponentFixture,
  TestBed,
  fakeAsync,
  flush,
} from '@angular/core/testing';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSlideToggleChange } from '@angular/material/slide-toggle';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { eventsMatching } from './alert-text';
import { DfAlertsComponent } from './df-alerts.component';

const API = '/_internal/alerts';

const channel = (id: number, target: string, name = `Channel ${id}`) => ({
  id,
  name,
  type: 'slack',
  is_active: true,
  target,
});
const rule = (id: number, channel_id: number) => ({
  id,
  name: `Rule ${id}`,
  event_pattern: 'system.role.*',
  channel: `Channel ${channel_id}`,
  channel_id,
  severity: 'warning',
  rate_limit_seconds: 0,
  template_message: '',
  is_active: true,
});
const sent = (id: number, status: string, extra = {}) => ({
  id,
  channel_id: 1,
  event_name: 'system.role.modified',
  payload_sent: JSON.stringify({ role_name: 'Claims analyst' }),
  status,
  response_code: null,
  error_message: null,
  created_at: '2026-12-24T22:21:42.000000Z',
  ...extra,
});
const EVENTS = [
  { label: 'Role — edited', pattern: 'system.role.modified' },
  { label: 'Role — any change', pattern: 'system.role.*' },
];

describe('DfAlertsComponent', () => {
  let fixture: ComponentFixture<DfAlertsComponent>;
  let http: HttpTestingController;
  let page: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        DfAlertsComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
        RouterTestingModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
    });
    fixture = TestBed.createComponent(DfAlertsComponent);
    http = TestBed.inject(HttpTestingController);
    page = fixture.nativeElement;
  });

  afterEach(() => http.verify());

  function answer(data: Record<string, unknown[]>): void {
    fixture.detectChanges();
    for (const name of ['events', 'channels', 'rules', 'log']) {
      http
        .expectOne(`${API}/${name}`)
        .flush({ resource: data[name] ?? (name === 'events' ? EVENTS : []) });
    }
    fixture.detectChanges();
  }

  const section = (name: string) =>
    page.querySelector<HTMLElement>(`.alerts__${name}`);
  const button = (text: string) =>
    Array.from(page.querySelectorAll('button')).find(
      b => b.textContent?.trim() === text
    );
  function submit(): void {
    page.querySelector('form')?.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
  }

  it('says that a channel without a URL sends nothing and offers to set it up', () => {
    answer({ channels: [channel(1, 'not configured')], rules: [rule(1, 1)] });

    expect(section('channels')?.textContent).toContain(
      'No webhook URL, nothing is sent'
    );
    expect(section('rules')?.textContent).toContain(
      'Nothing is sent until Channel 1 is set up.'
    );
    expect(button('Set up')).toBeDefined();
    expect(button('Send test')).toBeUndefined();
  });

  it('sets up a channel and moves its rules to it', () => {
    answer({
      channels: [channel(1, 'not configured'), channel(2, 'https://a.test')],
      rules: [rule(1, 1), rule(2, 2), rule(3, 1)],
    });
    button('Set up')?.click();
    fixture.detectChanges();
    const draft = fixture.componentInstance.channelDraft;
    if (draft) {
      draft.url = 'https://hooks.example.com/services/a';
    }
    fixture.componentInstance.saveChannel({ valid: true } as never);

    const created = http.expectOne(`${API}/channels`);
    expect(created.request.body).toEqual({
      name: 'Channel 1',
      type: 'slack',
      url: 'https://hooks.example.com/services/a',
    });
    created.flush({ id: 9 });
    for (const id of [1, 3]) {
      const moved = http.expectOne(`${API}/rules/${id}`);
      expect(moved.request.body).toEqual({ channel_id: 9 });
      moved.flush({ id });
    }
    answer({});
    expect(fixture.componentInstance.channelDraft).toBeNull();
  });

  it('keeps the form and shows why the server refused the URL', () => {
    answer({});
    button('Create channel')?.click();
    fixture.detectChanges();
    fixture.componentInstance.saveChannel({ valid: true } as never);
    http
      .expectOne(`${API}/channels`)
      .flush(
        { error: { code: 400, message: 'The address is not accepted.' } },
        { status: 400, statusText: 'Bad Request' }
      );
    fixture.detectChanges();

    expect(page.querySelector('form [role=alert]')?.textContent).toContain(
      'The address is not accepted.'
    );
  });

  it('shows the missing fields instead of saving', async () => {
    answer({});
    button('Create channel')?.click();
    fixture.detectChanges();
    await fixture.whenStable();
    submit();

    const errors = Array.from(page.querySelectorAll('mat-error'), e =>
      e.textContent?.trim()
    );
    expect(errors).toEqual([
      'Enter a name',
      'Enter the full URL, starting with https://',
    ]);
  });

  it('leaves an untouched field alone when another one is used first', async () => {
    answer({});
    button('Create channel')?.click();
    fixture.detectChanges();
    await fixture.whenStable();
    const name = page.querySelector<HTMLInputElement>('[name=channelName]');
    name?.dispatchEvent(new Event('focus'));
    name?.dispatchEvent(new Event('blur'));
    fixture.detectChanges();
    expect(page.querySelector('mat-error')).toBeNull();
  });

  it('asks for the address the chosen service gives out', async () => {
    answer({});
    button('Create channel')?.click();
    const draft = fixture.componentInstance.channelDraft;
    if (!draft) throw new Error('no form');
    draft.type = 'pagerduty';
    fixture.detectChanges();
    await fixture.whenStable();
    const form = page.querySelector('form');
    expect(form?.textContent).toContain('PagerDuty integration URL');
    expect(
      page.querySelector<HTMLInputElement>('[name=channelUrl]')?.placeholder
    ).toContain('events.pagerduty.com');
    draft.url = 'https://events.pagerduty.com/v2/enqueue';
    fixture.detectChanges();
    expect(form?.textContent).toContain('does not take text messages');
  });

  it('names the events a pattern covers', () => {
    const events = [
      { label: 'Role created', pattern: 'system.role.created' },
      { label: 'Role deleted', pattern: 'system.role.deleted' },
      { label: 'User deleted', pattern: 'system.user.deleted' },
      { label: 'Any role change', pattern: 'system.role.*' },
    ];
    expect(eventsMatching('system.*.deleted', events)).toEqual([
      'Role deleted',
      'User deleted',
    ]);
    expect(eventsMatching('system.role.created', events)).toEqual([
      'Role created',
    ]);
    expect(eventsMatching('systemXrole.*', events)).toEqual([]);
    expect(eventsMatching('system.(', events)).toEqual([]);
  });

  it('puts the switch back when a rule could not be saved', () => {
    answer({ channels: [channel(1, 'https://a.test')], rules: [rule(1, 1)] });
    const { rule: shown } = fixture.componentInstance.rules[0];
    const source = { checked: false };
    fixture.componentInstance.toggleRule(shown, {
      checked: false,
      source,
    } as MatSlideToggleChange);
    http
      .expectOne(`${API}/rules/1`)
      .flush({}, { status: 500, statusText: 'Server Error' });

    expect(source.checked).toBe(true);
    expect(shown.is_active).toBe(true);
  });

  it('asks before it deletes a rule', () => {
    answer({ channels: [channel(1, 'https://a.test')], rules: [rule(1, 1)] });
    const open = jest
      .spyOn(fixture.debugElement.injector.get(MatDialog), 'open')
      .mockReturnValue({ afterClosed: () => of(undefined) } as never);
    page.querySelector<HTMLElement>('[aria-label="Delete Rule 1"]')?.click();

    expect(open).toHaveBeenCalledTimes(1);
    http.expectNone(`${API}/rules/1`);
  });

  it('names what was sent and finds alerts that were not', () => {
    answer({
      channels: [channel(1, 'https://a.test')],
      log: [
        sent(3, 'failed', { response_code: 404 }),
        sent(2, 'skipped'),
        sent(1, 'sent'),
      ],
    });
    const rows = () =>
      Array.from(page.querySelectorAll('.alerts__log tbody tr'), r =>
        Array.from(r.querySelectorAll('td'), c =>
          c.textContent?.replace(/\s+/g, ' ').trim()
        ).join(' | ')
      );
    // The second time is the one phones show, under the event.
    expect(rows()[0]).toMatch(
      /^(.+) \| Role edited \1 \| Claims analyst \| Channel 1 \| Failed HTTP 404$/
    );
    // Phones keep the reason of a failure and leave out the others.
    expect(page.querySelectorAll('.alerts__log .alerts__wide').length).toBe(1);

    fixture.componentInstance.filterStatus = 'skipped';
    fixture.componentInstance.applyFilter();
    fixture.detectChanges();
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toContain('Not sent');
  });

  it('marks only the rules that cannot send when others can', () => {
    answer({
      channels: [channel(1, 'not configured'), channel(2, 'https://a.test')],
      rules: [rule(1, 1), rule(2, 2)],
    });
    const rules = section('rules')?.textContent;
    expect(rules?.match(/not set up/g)).toHaveLength(1);
    expect(rules).not.toContain('Nothing is sent');
  });

  it('joins like alerts in a row and shows 20 lines a page', () => {
    const others = Array.from({ length: 25 }, (_, i) =>
      sent(i + 10, 'sent', {
        payload_sent: JSON.stringify({ role_name: `Role ${i}` }),
      })
    );
    answer({
      channels: [channel(1, 'https://a.test')],
      log: [sent(3, 'sent'), sent(2, 'sent'), sent(1, 'failed'), ...others],
    });
    const lines = () => page.querySelectorAll('.alerts__log tbody tr');
    expect(lines()).toHaveLength(20);
    expect(lines()[0].textContent).toContain('2 times');
    expect(lines()[1].textContent).toContain('Failed');

    page
      .querySelector<HTMLElement>('.mat-mdc-paginator-navigation-next')
      ?.click();
    fixture.detectChanges();
    expect(lines()).toHaveLength(7);
  });

  it('says that alerts could not be loaded and tries again', () => {
    fixture.detectChanges();
    http.expectOne(`${API}/events`).flush({ resource: [] });
    http
      .expectOne(`${API}/channels`)
      .flush({}, { status: 500, statusText: 'Server Error' });
    http.match(() => true);
    fixture.detectChanges();
    expect(page.textContent).toContain('Alerts could not be loaded');
    expect(section('channels')).toBeNull();

    button('Try again')?.click();
    answer({});
    expect(page.textContent).not.toContain('Alerts could not be loaded');
    expect(section('channels')?.textContent).toContain('No channel yet');
  });

  it('moves the focus to the next rule after a delete, then to Create rule', fakeAsync(() => {
    document.body.appendChild(page);
    const channels = [channel(1, 'https://a.test')];
    answer({ channels, rules: [rule(1, 1), rule(2, 1)] });
    jest
      .spyOn(fixture.debugElement.injector.get(MatDialog), 'open')
      .mockReturnValue({ afterClosed: () => of(true) } as never);
    const remove = (id: number, rules: object[]) => {
      const trash = page.querySelector<HTMLElement>(
        `[aria-label="Delete Rule ${id}"]`
      );
      trash?.focus();
      trash?.click();
      http.expectOne(`${API}/rules/${id}`).flush({});
      answer({ channels, rules });
      flush();
    };

    remove(1, [rule(2, 1)]);
    expect(document.activeElement?.getAttribute('aria-label')).toBe(
      'Delete Rule 2'
    );
    remove(2, []);
    expect(document.activeElement).toBe(button('Create rule'));
    page.remove();
  }));
});
