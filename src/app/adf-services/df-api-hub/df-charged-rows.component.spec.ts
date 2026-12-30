import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { DfSystemConfigDataService } from 'src/app/shared/services/df-system-config-data.service';
import { DfChargedRowsComponent } from './df-charged-rows.component';

const URL = '/api/v2/system/charged_rows/14';

describe('DfChargedRowsComponent', () => {
  let fixture: ComponentFixture<DfChargedRowsComponent>;
  let http: HttpTestingController;

  function open(chargedRows: boolean | undefined) {
    TestBed.configureTestingModule({
      imports: [
        DfChargedRowsComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        {
          provide: DfSystemConfigDataService,
          useValue: { environment: { platform: { rules: { chargedRows } } } },
        },
      ],
    });
    fixture = TestBed.createComponent(DfChargedRowsComponent);
    fixture.componentInstance.serviceId = 14;
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
  }
  const answer = (more: object) => ({
    serviceId: 14,
    charged: true,
    showRows: false,
    by: null,
    at: null,
    ...more,
  });
  const button = () =>
    fixture.nativeElement.querySelector(
      '[data-testid="charged-switch"]'
    ) as HTMLButtonElement | null;

  it('asks nothing on a server without the switch', () => {
    open(undefined);
    http.verify();
    expect(button()).toBeNull();
  });

  it('is not there where rows cost nothing', () => {
    open(true);
    http.expectOne(URL).flush(answer({ charged: false }));
    fixture.detectChanges();
    expect(button()).toBeNull();
  });

  it('has no headline beside a key link, and an alert when it fails', () => {
    open(true);
    fixture.componentInstance.titled = false;
    http.expectOne(URL).flush(answer({ showRows: true }));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('h2')).toBeNull();
    button()!.click();
    http
      .expectOne(({ method }) => method === 'PATCH')
      .flush(
        { error: { message: 'Not allowed.' } },
        { status: 403, statusText: '' }
      );
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('[role="alert"]')
    ).not.toBeNull();
    expect(button()).not.toBeNull();
  });

  it('switches on only for somebody who knows the cost', () => {
    open(true);
    http.expectOne(URL).flush(answer({}));
    fixture.detectChanges();
    button()!.click();
    http.expectNone(URL);
    fixture.componentInstance.known.set(true);
    fixture.detectChanges();
    button()!.click();
    const { request } = http.expectOne(URL);
    expect(request.method).toBe('PATCH');
    expect(request.body).toEqual({ showRows: true, acknowledgedCost: true });
  });

  it('switches off with one press, and asks again the next time', () => {
    open(true);
    http.expectOne(URL).flush(answer({ showRows: true, by: 'Office' }));
    fixture.detectChanges();
    button()!.click();
    const call = http.expectOne(URL);
    expect(call.request.body).toEqual({ showRows: false });
    call.flush(answer({ by: 'Office' }));
    fixture.detectChanges();
    expect(fixture.componentInstance.known()).toBe(false);
    expect(button()!.getAttribute('aria-disabled')).toBe('true');
  });
});
