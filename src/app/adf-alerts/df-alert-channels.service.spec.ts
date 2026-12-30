import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { STOPPED_CALLED } from './alert-basics';
import { AlertRule, DfAlertChannelsService } from './df-alert-channels.service';

const RULES = '/_internal/alerts/rules';

describe('rules about stopped keys', () => {
  let service: DfAlertChannelsService;
  let http: HttpTestingController;
  const key = { id: 7, name: 'Portal' };
  const rule = (extra: Partial<AlertRule>) =>
    ({
      id: 3,
      name: 'A rule',
      event_pattern: STOPPED_CALLED,
      channel_id: 1,
      is_active: true,
      conditions: null,
      ...extra,
    }) as AlertRule;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
    service = TestBed.inject(DfAlertChannelsService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('adds none for one key where the one for all is on', () => {
    service.watchKey(key, 2, [rule({})]).subscribe();
    const moved = http.expectOne(`${RULES}/3`);
    expect(moved.request.body).toEqual({ channel_id: 2 });
  });

  it('adds one for the key where none is on for all', () => {
    service.watchKey(key, 2, [rule({ is_active: false })]).subscribe();
    const made = http.expectOne(RULES).request;
    expect(made.body).toMatchObject({ conditions: { app_id: 7 } });
  });

  it('turns the one for a key into the one for all', () => {
    const one = rule({
      name: 'Portal: used after it was stopped or replaced',
      conditions: { app_id: 7 },
    });
    service.addReady(1, [STOPPED_CALLED], [one]).subscribe();
    const wide = http.expectOne(`${RULES}/3`);
    expect(wide.request.body).toMatchObject({ conditions: {} });
    wide.flush({});
    http.expectOne(`${RULES}/presets`).flush({ resource: [] });
  });

  it('leaves a rule that somebody wrote alone', () => {
    const own = rule({ conditions: { app_id: 7 } });
    service.addReady(1, [STOPPED_CALLED], [own]).subscribe();
    http.expectOne(`${RULES}/presets`).flush({ resource: [] });
  });
});
