import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import {
  ADDRESS_PLACE,
  DfServerAddressService,
} from './df-server-address.service';

describe('DfServerAddressService', () => {
  afterEach(() => localStorage.clear());

  it('writes the address everyone reaches into a text from this page', () => {
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
    const service = TestBed.inject(DfServerAddressService);
    const http = TestBed.inject(HttpTestingController);
    expect(service.origin()).toBe(window.location.origin);
    service.load().subscribe();
    http.expectOne('/api/v2/system/custom').flush({
      resource: [
        { name: 'ui_server_address', value: { origin: 'https://api.test' } },
      ],
    });
    expect(service.origin()).toBe('https://api.test');
    expect(service.apply(`curl ${window.location.origin}/api/v2/x`)).toBe(
      'curl https://api.test/api/v2/x'
    );
  });

  it('keeps what else is stored with the address', () => {
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
    const http = TestBed.inject(HttpTestingController);
    TestBed.inject(DfServerAddressService).save('https://api.test').subscribe();
    http.expectOne('/api/v2/system/custom').flush({
      resource: [
        { name: 'ui_server_address', value: { origin: '', name: 'Clinic' } },
      ],
    });
    expect(
      http.expectOne('/api/v2/system/custom').request.body.resource[0].value
    ).toMatchObject({ name: 'Clinic', origin: 'https://api.test' });
  });

  it('leaves a gap for others until the address is known', () => {
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
    const service = TestBed.inject(DfServerAddressService);
    // The tests run on an address that only this computer can open.
    expect(service.forOthers()).toBe(ADDRESS_PLACE);
    service.load().subscribe();
    TestBed.inject(HttpTestingController)
      .expectOne('/api/v2/system/custom')
      .flush({
        resource: [
          { name: 'ui_server_address', value: { origin: 'https://api.test' } },
        ],
      });
    expect(service.forOthers()).toBe('https://api.test');
  });
});
