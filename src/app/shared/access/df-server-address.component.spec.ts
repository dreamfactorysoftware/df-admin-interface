import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { DfServerAddressComponent } from './df-server-address.component';
import { DfServerAddressService } from './df-server-address.service';

const URL_CUSTOM = '/api/v2/system/custom';

describe('DfServerAddressComponent', () => {
  afterEach(() => localStorage.clear());

  it('proposes the address of this page, saved with one press', () => {
    TestBed.configureTestingModule({
      imports: [
        DfServerAddressComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
    });
    // The page of a test is open on this computer; this one is not.
    Object.defineProperty(TestBed.inject(DfServerAddressService), 'localPage', {
      value: false,
    });
    const fixture = TestBed.createComponent(DfServerAddressComponent);
    fixture.componentRef.setInput('forOthers', true);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const find = (id: string) =>
      (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
        `[data-testid="${id}"]`
      );
    expect(find('server-address-proposal')).toBeNull();
    http.expectOne(URL_CUSTOM).flush({ resource: [] });
    fixture.detectChanges();
    expect(find('server-address-input')).toBeNull();
    find('server-address-other')?.click();
    fixture.detectChanges();
    expect(find('server-address-input')).not.toBeNull();
    fixture.componentInstance.other.set(false);
    fixture.componentInstance.save('https://api.example.com');
    http.expectOne(URL_CUSTOM).flush({});
    fixture.detectChanges();
    expect(find('server-address-proposal')).toBeNull();
    expect(find('server-address-saved')).not.toBeNull();
  });
});
