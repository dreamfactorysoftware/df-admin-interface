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

  function answer(
    data: Record<string, unknown[]>,
    more: Record<string, object> = {}
  ): void {
    fixture.detectChanges();
    for (const name of ['events', 'channels', 'rules', 'log']) {
      http.expectOne(`${API}/${name}`).flush({
        resource: data[name] ?? (name === 'events' ? EVENTS : []),
        ...more[name],
      });
    }
    http
      .match(r => r.method === 'GET' && r.url === `${API}/rules/presets`)
      .forEach(r => r.flush({ resource: [], ...more['presets'] }));
    fixture.detectChanges();
  }

  const section = (name: string) =>
    page.querySelector<HTMLElement>(`.alerts__${name}`);
  const button = (text: string) =>
    Array.from(page.querySelectorAll('button')).find(
      b => b.textContent?.trim() === text
    );
  /** The three dots of a rule. Texts are their keys here. */
  const actions = (index: number) =>
    page.querySelectorAll<HTMLElement>('.alerts__actions button')[index - 1];
  const inMenu = (key: string) => {
    const item = Array.from(
      document.querySelectorAll<HTMLElement>('.mat-mdc-menu-item')
    ).find(b => b.textContent?.trim().endsWith(key));
    if (!item) throw new Error(`no ${key} in the menu`);
    return item;
  };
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
      'Nothing is sent until Channel 1 is set up'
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
    fixture.componentInstance.toggleRule(fixture.componentInstance.rules[0], {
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
    actions(1).click();
    fixture.detectChanges();
    inMenu('delete').click();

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

  it('has nobody to tell before a channel has an address', () => {
    answer({
      channels: [channel(1, 'https://a.test'), channel(2, 'not configured')],
      log: [
        sent(4, 'sent', { event_name: 'test', is_test: true }),
        sent(3, 'skipped', { skipped: 'nobody' }),
        sent(2, 'skipped', { skipped: 'channel_off' }),
        // An older server does not say why.
        sent(1, 'skipped', { channel_id: 2 }),
      ],
    });
    const { shownLog } = fixture.componentInstance;
    expect(shownLog.map(l => [l.event, l.state, l.light, l.reason])).toEqual([
      ['Test message', 'Sent', 'ok', ''],
      ['Role edited', 'Nobody to tell', 'idle', ''],
      ['Role edited', 'Not sent', 'open', 'channel off'],
      ['Role edited', 'Nobody to tell', 'idle', ''],
    ]);
  });

  it('marks only the rules that cannot send when others can', () => {
    answer({
      channels: [channel(1, 'not configured'), channel(2, 'https://a.test')],
      rules: [rule(1, 1), rule(2, 2)],
    });
    const cells = Array.from(
      page.querySelectorAll('.alerts__rules tbody td:nth-child(4)')
    ).map(cell => cell.textContent?.includes('not set up'));
    expect(cells).toEqual([true, false]);
    expect(section('rules')?.textContent).not.toContain('Nothing is sent');
  });

  it('offers a channel that works to a rule that reaches nobody', () => {
    answer({
      channels: [channel(1, 'not configured'), channel(2, 'https://a.test')],
      rules: [rule(1, 1)],
    });
    const toggle = section('rules')?.querySelector('button[role="switch"]');
    expect(toggle?.getAttribute('aria-checked')).toBe('false');
    button('Send to Channel 2')?.click();
    const moved = http.expectOne(`${API}/rules/1`);
    expect(moved.request.body).toEqual({ is_active: true, channel_id: 2 });
    // Attached, so that something can have the focus.
    document.body.append(page);
    moved.flush({});
    expect(document.activeElement).toBe(toggle);
    answer({ channels: [channel(2, 'https://a.test')], rules: [rule(1, 2)] });
    expect(section('rules')?.textContent).not.toContain('Send to Channel');
  });

  it('says of a channel that fails what was tried, and the ways out', () => {
    const fails = {
      ...channel(1, 'a@example.com', 'E-mail'),
      type: 'email',
      state: 'fails',
      last_ok: false,
      failing_since: '2026-12-24 21:43:00',
      last_error: 'The mail server mail.example.org, port 25, did not answer.',
      last_server: { service_id: 7, label: 'Company mail' },
    };
    const works = { ...channel(2, 'https://a.test'), state: 'delivers' };
    answer(
      { channels: [fails, works], rules: [rule(1, 1)] },
      { channels: { mail: { ready: true } } }
    );
    const text = section('channels')?.textContent;
    expect(text).toContain('mail.example.org, port 25');
    expect(text).toContain('Nothing has arrived since');
    expect(button('Send again')).toBeDefined();
    const out = page.querySelector('[data-testid="alerts-way-out"]');
    expect(out?.querySelector('a')?.getAttribute('href')).toBe(
      '/api-connections/api-types/utility/7'
    );
    expect(button('Send to Channel 2 instead')).toBeDefined();
  });

  it('puts equal failures on one line, whatever came between them', () => {
    answer({
      channels: [channel(1, 'https://a.test')],
      log: [sent(3, 'failed'), sent(2, 'sent'), sent(1, 'failed')],
    });
    const { shownLog } = fixture.componentInstance;
    expect(shownLog.map(l => [l.state, l.count])).toEqual([
      ['Failed', 2],
      ['Sent', 1],
    ]);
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
      actions(1).focus();
      actions(1).click();
      fixture.detectChanges();
      flush();
      inMenu('delete').click();
      fixture.detectChanges();
      flush();
      http.expectOne(`${API}/rules/${id}`).flush({});
      answer({ channels, rules });
      flush();
    };

    remove(1, [rule(2, 1)]);
    expect(document.activeElement).toBe(actions(1));
    expect(actions(1).closest('tr')?.textContent).toContain('Rule 2');
    remove(2, []);
    expect(document.activeElement).toBe(button('Create rule'));
    page.remove();
  }));

  it('does not show one message as two', () => {
    const error_message = 'In the message of the rule "Key changes".';
    answer({
      channels: [channel(1, 'https://a.test')],
      log: [sent(2, 'sent', { error_message }), sent(1, 'sent')],
    });
    const [other, own] = fixture.componentInstance.log;
    expect(other).toMatchObject({ light: 'idle', reason: error_message });
    expect(own).toMatchObject({ light: 'ok', state: 'Sent' });
  });

  describe('Tell me when', () => {
    const events = [
      ...EVENTS,
      ...['key.stopped_called', 'key.refused_repeatedly', 'api.failing'].map(
        pattern => ({
          label: pattern,
          pattern,
          condition: true,
          settings: ['count', 'minutes', 'app_id'],
          defaults: { count: 5, minutes: 10 },
        })
      ),
    ];
    const mail = (ready: boolean) => ({
      channels: { mail: { ready, service_id: null, reason: null } },
    });
    const email = {
      ...channel(4, 'me@example.com', 'E-mail'),
      type: 'email',
      last_test_at: null as string | null,
      last_ok: null as boolean | null,
      last_error: null as string | null,
    };
    const byId = (id: string) =>
      page.querySelector<HTMLElement>(`[data-testid="${id}"]`);

    it('makes the channel, every ready rule and a test in one press', () => {
      // One is on for a channel nobody has set up.
      const waits = { ...rule(9, 1), event_pattern: 'api.failing' };
      answer(
        { events, channels: [channel(1, 'not configured')], rules: [waits] },
        mail(true)
      );
      // Nothing works, so nothing looks switched on.
      expect(
        byId('alerts-ready')?.querySelector('input, mat-slide-toggle')
      ).toEqual(byId('alerts-email'));
      const { componentInstance } = fixture;
      componentInstance.email = ' me@example.com ';
      componentInstance.tellMe({ valid: true } as never);
      const made = http.expectOne(`${API}/channels`);
      expect(made.request.body).toMatchObject({
        type: 'email',
        recipients: 'me@example.com',
      });
      made.flush({ id: 4 });
      const rules = http.expectOne(`${API}/rules/presets`);
      expect(rules.request.body).toEqual({
        channel_id: 4,
        events: ['key.stopped_called', 'key.refused_repeatedly'],
      });
      rules.flush({ resource: [] });
      const moved = http.expectOne(`${API}/rules/9`);
      expect(moved.request.body).toEqual({ is_active: true, channel_id: 4 });
      moved.flush({});
      http.expectOne(`${API}/channels/4/test`).flush({ status: 'sent' });
      answer({ events, channels: [{ ...email, last_ok: true }] }, mail(true));
      expect(byId('alerts-email')).toBeNull();
      expect(section('channels')?.innerHTML).toContain('data-st="ok"');
    });

    it('says where e-mail is set up while none can be sent', () => {
      answer({ events }, mail(false));
      expect(byId('alerts-email')).toBeNull();
      expect(
        byId('alerts-no-mail')?.querySelector('a')?.getAttribute('href')
      ).toContain('create?type=smtp_email');
    });

    it('is absent on a server without these rules', () => {
      answer({ channels: [channel(1, 'https://a.test')] });
      expect(byId('alerts-ready')).toBeNull();
      expect(
        page.querySelector('.alerts__channels .mat-mdc-icon-button')
      ).toBeNull();
    });

    it('lights a channel only after a test arrived and says why not', () => {
      answer({ events, channels: [email] }, mail(true));
      expect(section('channels')?.innerHTML).toContain('data-st="idle"');
      fixture.componentInstance.testChannel(email);
      http.expectOne(`${API}/channels/4/test`).flush({
        status: 'failed',
        message: 'The mail server did not answer.',
      });
      const failed = {
        ...email,
        last_ok: false,
        last_test_at: new Date().toISOString(),
        last_error: 'The mail server did not answer.',
      };
      answer({ events, channels: [failed] }, mail(true));
      expect(section('channels')?.innerHTML).toContain('data-st="open"');
      expect(section('channels')?.textContent).toContain(
        'The mail server did not answer.'
      );
    });

    it('says where they go, and puts a switch back that was not saved', () => {
      const channels = [email];
      answer({ events, channels }, mail(true));
      expect(byId('alerts-target')?.textContent).toContain('me@example.com');
      const source = { checked: true };
      const { componentInstance } = fixture;
      componentInstance.toggleReady(componentInstance.ready[0], {
        checked: true,
        source,
      } as never);
      http
        .expectOne(`${API}/rules/presets`)
        .flush({}, { status: 500, statusText: 'Server Error' });
      answer({ events, channels }, mail(true));
      expect(source.checked).toBe(false);
      expect(componentInstance.readyError).not.toBeNull();
    });

    it('says that APIs are asked, only where the server does that', () => {
      const text = (more: object) => {
        answer(
          {
            events: events.map(e =>
              e.pattern === 'api.failing' ? { ...e, ...more } : e
            ),
          },
          mail(true)
        );
        return byId('alerts-ready')?.textContent;
      };
      expect(text({})).not.toContain('failed checks');
      fixture.componentInstance.refresh();
      expect(text({ asks_every: 5 })).toContain(
        'or two failed checks in a row, one every 5 minutes'
      );
    });

    it('names what fails already, and whether a message will come about it', () => {
      const failing_now = [
        { service: 'rates', label: 'Treasury rates', since: '2026-12-24' },
      ];
      answer(
        { events, channels: [email] },
        { ...mail(true), presets: { failing_now } }
      );
      const told = () => byId('alerts-failing-already')?.textContent;
      expect(told()).toContain('Treasury rates is down since');
      expect(told()).toContain('No message about that until');
      const on = { ...rule(1, 4), event_pattern: 'api.failing' };
      fixture.componentInstance.refresh();
      const now = (known_for: number[]) => ({
        rules: {
          failing_now: [{ ...failing_now[0], rule_ids: [1], known_for }],
        },
      });
      answer(
        { events, channels: [email], rules: [on] },
        { ...mail(true), ...now([1]) }
      );
      expect(told()).toContain('No message about that until');
      fixture.componentInstance.refresh();
      answer(
        { events, channels: [email], rules: [on] },
        { ...mail(true), ...now([]) }
      );
      expect(told()).toContain('This alert covers it');
    });

    it('does not give a number for a key that was deleted', () => {
      const rules = [
        {
          ...rule(1, 4),
          event_pattern: 'key.stopped_called',
          conditions: { app_id: 7 },
        },
      ];
      answer({ events, channels: [email], rules }, mail(true));
      http
        .expectOne(req => req.url.endsWith('/system/app'))
        .flush({ resource: [{ id: 8, name: 'Another' }] });
      http
        .expectOne(req => req.url.endsWith('/system/service'))
        .flush({ resource: [] });
      fixture.detectChanges();
      expect(byId('alerts-ready')?.textContent).toContain(
        'On only for a deleted key'
      );
    });

    it('offers what is missing once another one works, for every key', () => {
      const own = {
        ...rule(1, 4),
        event_pattern: 'key.stopped_called',
        conditions: { app_id: 7 },
      };
      const channels = [email];
      const read = (rules: object[]) =>
        answer({ events, channels, rules }, mail(true));
      const names = () => {
        http
          .expectOne(req => req.url.endsWith('/system/app'))
          .flush({ resource: [{ id: 7, name: 'Lending portal' }] });
        http
          .expectOne(req => req.url.endsWith('/system/service'))
          .flush({ resource: [] });
        fixture.detectChanges();
      };
      read([own]);
      names();
      expect(byId('alerts-ready')?.textContent).toContain(
        'On only for Lending portal'
      );
      expect(byId('alerts-also')?.textContent).toContain(
        'Also when an API fails, a key is refused again and again, or any stopped or replaced key is used?'
      );
      byId('alerts-also')?.querySelector('button')?.click();
      const more = http.expectOne(`${API}/rules/presets`);
      expect(more.request.body).toEqual({
        channel_id: 4,
        events: ['api.failing', 'key.refused_repeatedly', 'key.stopped_called'],
      });
      more.flush({
        resource: [
          { id: 2, is_active: true },
          { id: 3, is_active: false },
        ],
      });
      // It was there and off.
      const off = http.expectOne(`${API}/rules/3`);
      expect(off.request.body).toEqual({ is_active: true });
      off.flush({});
      read([
        own,
        { ...rule(2, 4), event_pattern: 'api.failing' },
        { ...rule(3, 4), event_pattern: 'key.refused_repeatedly' },
        { ...rule(5, 4), event_pattern: 'key.stopped_called' },
      ]);
      expect(byId('alerts-also')).toBeNull();
    });

    it('starts a new channel with e-mail where that can be sent', () => {
      answer({ events, channels: [email] }, mail(true));
      fixture.componentInstance.openChannel();
      expect(fixture.componentInstance.channelDraft).toMatchObject({
        type: 'email',
        name: 'E-mail',
      });
      fixture.componentInstance.openChannel(null, ['api.failing']);
      expect(fixture.componentInstance.channelDraft?.type).toBe('slack');
    });

    it('sends the time zone, and says why messages have no links', () => {
      const server = { address: null, name: null, timezone: 'UTC' };
      const { channels: more } = mail(true);
      const read = (address: string | null) =>
        answer(
          { events, channels: [{ ...email, timezone: null }] },
          { channels: { ...more, server: { ...server, address } } }
        );
      read(null);
      const { componentInstance } = fixture;
      componentInstance.address = 'http://localhost:8080';
      componentInstance.saveAddress();
      expect(componentInstance.addressError).toContain('other computers');
      componentInstance.address = 'api.example.org';
      componentInstance.saveAddress();
      const custom = (method: string) =>
        http.expectOne(
          req => req.method === method && req.url.endsWith('/system/custom')
        );
      custom('GET').flush({ resource: [] });
      const kept = custom('POST');
      expect(kept.request.body.resource[0].value.origin).toBe(
        'https://api.example.org'
      );
      kept.flush({});
      read(null);
      expect(byId('alerts-no-address')).not.toBeNull();
      expect(componentInstance.variables).toContain('{{local_time}}');
      componentInstance.openChannel(componentInstance.channels[0]);
      const draft = componentInstance.channelDraft;
      expect(draft?.timezone).toBe('');
      if (draft) draft.timezone = 'Europe/Berlin';
      componentInstance.saveChannel({ valid: true } as never);
      const saved = http.expectOne(`${API}/channels/4`);
      expect(saved.request.body.timezone).toBe('Europe/Berlin');
      saved.flush({ id: 4 });
      read('https://api.example.org');
      expect(byId('alerts-no-address')).toBeNull();
    });

    it('changes a channel and deletes it with its rules', () => {
      answer({ events, channels: [email], rules: [rule(1, 4)] }, mail(true));
      const view = fixture.componentInstance.channels[0];
      fixture.componentInstance.openChannel(view);
      const draft = fixture.componentInstance.channelDraft;
      if (!draft) throw new Error('no form');
      draft.url = 'other@example.com';
      fixture.componentInstance.saveChannel({ valid: true } as never);
      const saved = http.expectOne(`${API}/channels/4`);
      expect(saved.request.method).toBe('PUT');
      expect(saved.request.body.recipients).toBe('other@example.com');
      saved.flush({ id: 4 });
      answer({ events, channels: [email], rules: [rule(1, 4)] }, mail(true));

      jest
        .spyOn(fixture.debugElement.injector.get(MatDialog), 'open')
        .mockReturnValue({ afterClosed: () => of(true) } as never);
      fixture.componentInstance.removeChannel(
        fixture.componentInstance.channels[0]
      );
      const gone = http.expectOne(req => req.method === 'DELETE');
      expect(gone.request.urlWithParams).toBe(
        `${API}/channels/4?with_rules=true`
      );
      gone.flush({});
      answer({ events }, mail(true));
    });
  });
});
