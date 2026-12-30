import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { provideDecisions } from '../decisions/decisions.fixture';
import { DfDecisionsService } from '../decisions/df-decisions.service';
import { DfUserDataService } from '../services/df-user-data.service';
import { pressId } from '../interceptors/change-id.interceptor';
import { DfRealValuesService } from './df-real-values.service';
import { realValues } from './real-values.fixture';

describe('DfRealValuesService', () => {
  const before = realValues([], { newKeys: 'masked' });
  const now = realValues([], { newKeys: 'real' });
  let service: DfRealValuesService;
  let noteValues: jest.Mock;
  let noteTakenBack: jest.Mock;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        provideDecisions(),
        { provide: DfUserDataService, useValue: { userData$: of(null) } },
      ],
    });
    service = TestBed.inject(DfRealValuesService);
    const decisions = TestBed.inject(DfDecisionsService);
    noteValues = decisions.noteValues as jest.Mock;
    noteTakenBack = decisions.noteTakenBack as jest.Mock;
    jest
      .spyOn(service, 'read')
      .mockImplementation(fresh => of(fresh ? now : before));
  });

  it('takes no decision from what is taken back in a log', () => {
    service.undoLogged(of({})).subscribe();
    expect(noteTakenBack).toHaveBeenCalledWith(undefined, now);
    expect(noteValues).not.toHaveBeenCalled();
  });

  it('decides nothing when that did not work', () => {
    service
      .undoLogged(throwError(() => new Error()))
      .subscribe({ error: () => undefined });
    expect(noteTakenBack).not.toHaveBeenCalled();
  });

  describe('with the form of a column', () => {
    const month = {
      service: 'crm',
      table: 'users',
      column: 'seen_on',
      id: 'crm.users.seen_on',
      format: 'year_month' as const,
      was: null,
    };
    const change = { kind: 'key' as const, id: '4', values: 'masked' as const };
    let http: HttpTestingController;
    const formats = () => http.match(({ url }) => url.endsWith('/column'));
    const callers = () =>
      http.match(
        ({ url, method }) => method === 'PATCH' && url.endsWith('/callers')
      );
    const answer = (url: string, body: object) =>
      http
        .match(r => r.method === 'GET' && r.url.endsWith(url))
        .forEach(call => call.flush(body));
    beforeEach(() => (http = TestBed.inject(HttpTestingController)));

    it('saves it before the values, and takes it back with them', () => {
      const got = jest.fn();
      service.set([change], { formats: [month] }).subscribe(got);
      expect(callers()).toEqual([]);
      const [form] = formats();
      expect(form.request.body).toEqual({
        id: month.id,
        format: 'year_month',
      });
      form.flush({});
      answer('/data_masking', { features: ['callers'] });
      const [values] = callers();
      expect(values.request.body).toEqual({ changes: [change] });
      values.flush({ callers: [], previous: { version: '1' } });
      answer('/access', { roles: [] });
      const { previous } = got.mock.calls[0][0];
      service.takeBack(previous).subscribe();
      // The history does not have it, so the page writes it back.
      answer('/change_log', { resource: [] });
      answer('/data_masking', { features: ['callers'] });
      callers()[0].flush({ callers: [], previous: null });
      answer('/access', { roles: [] });
      expect(formats()[0].request.body).toMatchObject({ format: null });
    });

    it('leaves it to the history to take back what one press wrote', () => {
      const got = jest.fn();
      const press = pressId();
      service.set([change], { formats: [month] }).subscribe(got);
      formats()[0].flush({});
      answer('/data_masking', { features: ['callers'] });
      callers()[0].flush({ callers: [], previous: { version: '1' } });
      answer('/access', { roles: [] });
      const { previous } = got.mock.calls[0][0];
      const back = jest.fn();
      service.takeBack(previous).subscribe(back);
      answer('/change_log', {
        resource: [
          {
            id: 9,
            at: '2026-12-01 10:00:00',
            actionId: press,
            undo: { possible: true },
            entries: [{ id: 9, type: 'masking', changes: [] }],
          },
        ],
      });
      http.expectOne(({ url }) => url.endsWith('/change_log/9/undo')).flush({});
      answer('/data_masking', { features: ['callers'] });
      answer('/callers', { callers: [] });
      answer('/access', { roles: [] });
      expect(callers()).toEqual([]);
      expect(formats()).toEqual([]);
      expect(back.mock.calls[0][0]).toMatchObject({ previous: null });
    });

    it('puts it back where the values were refused', () => {
      const failed = jest.fn();
      service.set([change], { formats: [month] }).subscribe({ error: failed });
      formats()[0].flush({});
      answer('/data_masking', { features: ['callers'] });
      callers()[0].flush({}, { status: 409, statusText: 'no' });
      const [back] = formats();
      expect(back.request.body).toMatchObject({ format: null });
      expect(failed).not.toHaveBeenCalled();
      back.flush({});
      expect(failed).toHaveBeenCalled();
    });
  });
});
