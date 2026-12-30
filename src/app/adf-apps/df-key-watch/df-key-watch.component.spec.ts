import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { DfKeyWatchComponent } from './df-key-watch.component';

const API = '/_internal/alerts';
const slack = {
  id: 3,
  name: 'On call',
  type: 'slack',
  is_active: true,
  target: 'https://a.test',
  last_ok: true,
};
const mailOn = { ready: true, service_id: 5, reason: null };

describe('DfKeyWatchComponent', () => {
  let fixture: ComponentFixture<DfKeyWatchComponent>;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        DfKeyWatchComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
        RouterTestingModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        {
          provide: DfUserDataService,
          useValue: { userData: { email: 'me@example.com' } },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(DfKeyWatchComponent);
    fixture.componentInstance.key = { id: 4, name: 'Dashboard' };
    fixture.componentInstance.ngOnChanges();
    fixture.detectChanges();
  });
  afterEach(() => http.verify());

  const byId = (id: string) =>
    fixture.nativeElement.querySelector(`[data-testid="${id}"]`);
  function answer(channels: object[], rules: object[] = [], mail = mailOn) {
    http
      .expectOne(`${API}/events`)
      .flush({ resource: [{ label: '', pattern: 'key.stopped_called' }] });
    http.expectOne(`${API}/channels`).flush({ resource: channels, mail });
    http
      .expectOne(`${API}/rules`)
      .flush({ resource: rules, checked_at: new Date().toISOString() });
    fixture.detectChanges();
  }

  it('makes the rule in one press where a channel exists', () => {
    answer([slack]);
    byId('key-watch').click();
    const rule = http.expectOne(`${API}/rules`);
    expect(rule.request.body).toMatchObject({
      event_pattern: 'key.stopped_called',
      channel_id: 3,
      conditions: { app_id: 4 },
    });
    rule.flush({ id: 1 });
    answer([slack], [{ ...rule.request.body, id: 1, is_active: true }]);
    expect(byId('key-watched')).not.toBeNull();
    expect(byId('key-watch')).toBeNull();
  });

  it('then offers what else nobody would be told', () => {
    answer([slack]);
    expect(byId('key-watch-also')).toBeNull();
    byId('key-watch').click();
    const rule = http.expectOne(`${API}/rules`);
    rule.flush({ id: 1 });
    const own = { ...rule.request.body, id: 1, is_active: true };
    answer([slack], [own]);
    byId('key-watch-also').querySelector('button').click();
    // The rule for one key is from now on the one for all, not a second one.
    const wider = http.expectOne(`${API}/rules/1`);
    expect(wider.request.body.conditions).toEqual({});
    wider.flush({});
    const ready = http.expectOne(`${API}/rules/presets`);
    const events = [
      'api.failing',
      'key.refused_repeatedly',
      'key.stopped_called',
      'server.problem',
    ];
    expect(ready.request.body).toEqual({ channel_id: 3, events });
    ready.flush({ resource: [] });
    const rules = events.map(event_pattern => ({
      event_pattern,
      channel_id: 3,
      is_active: true,
    }));
    answer([slack], rules);
    expect(byId('key-watch-also')).toBeNull();
  });

  it('asks for the address where there is no channel, and tries it', () => {
    answer([]);
    byId('key-watch').click();
    fixture.detectChanges();
    // Not every account has a mailbox, so it is a question.
    expect(fixture.componentInstance.email).toBe('');
    byId('key-watch-mine').click();
    expect(fixture.componentInstance.email).toBe('me@example.com');
    fixture.componentInstance.saveEmail(true);
    const channel = http.expectOne(`${API}/channels`);
    expect(channel.request.body).toMatchObject({
      type: 'email',
      recipients: 'me@example.com',
    });
    channel.flush({ id: 8 });
    http.expectOne(`${API}/rules`).flush({ id: 1 });
    http.expectOne(`${API}/channels/8/test`).flush({ status: 'sent' });
    http.expectOne(`${API}/events`).flush({ resource: [] });
    expect(fixture.componentInstance.tested()).toBe(true);
  });

  it('keeps its sentence while it asks, and can be called off', () => {
    answer([]);
    byId('key-watch').click();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('apps.watch.stopped');
    byId('key-watch-cancel').click();
    fixture.detectChanges();
    expect(byId('key-watch-email')).toBeNull();
    expect(byId('key-watch')).not.toBeNull();
  });

  it('leads to the mail settings while no mail can be sent', () => {
    answer([], [], { ready: false, service_id: 5, reason: 'host' } as any);
    byId('key-watch').click();
    fixture.detectChanges();
    expect(byId('key-watch-email')).toBeNull();
    expect(
      byId('key-watch-no-mail').querySelector('a').getAttribute('href')
    ).toContain('/utility/5');
  });

  it('is absent on a server that cannot tell', () => {
    http.expectOne(`${API}/events`).flush({ resource: [] });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent.trim()).toBe('');
  });
});
