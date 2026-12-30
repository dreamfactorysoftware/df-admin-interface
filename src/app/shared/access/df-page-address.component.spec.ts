import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import {
  TestBed,
  discardPeriodicTasks,
  fakeAsync,
  tick,
} from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { ActivatedRoute } from '@angular/router';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { DfCallsService } from '../calls/df-calls.service';
import { DfPageAddressComponent } from './df-page-address.component';

const CORS = '/api/v2/system/cors';
const PAGE = 'https://app.example.com';
const entry = {
  id: 3,
  path: 'api/*',
  origin: 'https://other.example.com',
  header: '*',
  method: ['GET', 'POST'],
  enabled: true,
  supportsCredentials: true,
};

describe('DfPageAddressComponent', () => {
  const calls = jest.fn();

  const open = (entries: unknown[]) => {
    calls.mockReset().mockReturnValue(of({ rows: [] }));
    TestBed.configureTestingModule({
      imports: [
        DfPageAddressComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        { provide: ActivatedRoute, useValue: {} },
        { provide: DfCallsService, useValue: { calls } },
      ],
    });
    const fixture = TestBed.createComponent(DfPageAddressComponent);
    fixture.componentRef.setInput('service', 'claims');
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne(CORS).flush({ resource: entries });
    const text = () => fixture.nativeElement.textContent as string;
    return { page: fixture.componentInstance, fixture, http, text };
  };

  it('makes an entry for the page, without credentials', fakeAsync(() => {
    const { page, http, fixture, text } = open([]);
    page.allow('not an address at all');
    expect(page.state()).toBe('wrong');
    page.allow(`${PAGE}/orders?id=1`);
    const made = http.expectOne(request => request.url === CORS);
    expect(made.request.body.resource[0]).toMatchObject({
      origin: PAGE,
      path: 'api/*',
      supportsCredentials: false,
    });
    made.flush({ resource: [{ id: 9 }] });
    expect(page.allowed()).toEqual([PAGE]);
    tick(3000);
    fixture.detectChanges();
    expect(text()).toContain('page.waits');
    discardPeriodicTasks();
  }));

  it('joins the entry there is, as the server uses one for a path', () => {
    const { page, http } = open([entry]);
    page.allow(PAGE);
    const put = http.expectOne(`${CORS}/3`);
    expect(put.request.method).toBe('PUT');
    expect(put.request.body.origin).toBe(`${entry.origin},${PAGE}`);
    put.flush({});
    expect(page.allowed()).toEqual([entry.origin, PAGE]);
    // Allowed already: nothing is sent.
    page.allow(PAGE);
    http.verify();
  });

  it('says which call came, once a person signed in for it', fakeAsync(() => {
    const { page, fixture, text } = open([entry]);
    const call = {
      appId: 4,
      userId: null,
      caller: 'Web page',
      verb: 'GET',
      service: 'claims',
      resource: '_table/members',
      status: 401,
    };
    calls.mockReturnValue(of({ rows: [call] }));
    tick(3000);
    expect(page.call()).toBeNull();
    calls.mockReturnValue(of({ rows: [{ ...call, userId: 7 }] }));
    tick(3000);
    fixture.detectChanges();
    expect(text()).toContain('codes.notAllowed');
    calls.mockReturnValue(of({ rows: [{ ...call, userId: 7, status: 200 }] }));
    tick(3000);
    expect(page.light()).toBe('ok');
    discardPeriodicTasks();
  }));
});
