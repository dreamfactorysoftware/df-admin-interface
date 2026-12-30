import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { DfDataMaskingApiService } from 'src/app/adf-data-masking/data-masking-api.service';
import { ConnectService } from './connect.service';

describe('ConnectService', () => {
  const scan = jest.fn(() => of({}));
  const overview = jest.fn();
  const connect = (type: string, answers = true) => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        { provide: DfDataMaskingApiService, useValue: { scan, overview } },
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const done = jest.fn();
    TestBed.inject(ConnectService)
      .connect({ values: { database: 'shop' } } as never, type)
      .subscribe({ next: done, error: () => undefined });
    http
      .expectOne(
        ({ method, url }) => method === 'GET' && url.includes('system')
      )
      .flush({ resource: [] });
    http
      .expectOne(({ method }) => method === 'POST')
      .flush({ resource: [{ id: 7 }] });
    const tables = http.expectOne(({ url }) => url.endsWith('/_table'));
    if (answers) tables.flush({ resource: [{ name: 'claims' }] });
    else tables.flush('', { status: 500, statusText: 'No' });
    return done;
  };
  beforeEach(() => {
    scan.mockClear();
    overview.mockReset().mockReturnValue(of({}));
  });

  it('looks for personal data as soon as a database is connected', () => {
    expect(connect('mysql')).toHaveBeenCalled();
    expect(scan).toHaveBeenCalledWith('shop');
  });

  it('leaves one alone that costs money to read', () => {
    expect(connect('snowflake')).toHaveBeenCalled();
    expect(scan).not.toHaveBeenCalled();
  });

  it('does not scan one that did not answer', () => {
    connect('mysql', false);
    expect(scan).not.toHaveBeenCalled();
  });

  it('is connected all the same where nothing can be scanned', () => {
    overview.mockReturnValue(throwError(() => new Error('no')));
    expect(connect('mysql')).toHaveBeenCalled();
    expect(scan).not.toHaveBeenCalled();
  });

  it('takes no name from a text with a password in it', () => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        { provide: DfDataMaskingApiService, useValue: { scan, overview } },
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const named = (values: object) => {
      TestBed.inject(ConnectService)
        .connect({ values } as never, 'mysql')
        .subscribe({ error: () => undefined });
      http.expectOne(({ method }) => method === 'GET').flush({ resource: [] });
      const { name, label } = http.expectOne(({ method }) => method === 'POST')
        .request.body.resource[0];
      return [name, label];
    };
    expect(named({ database: 'shop;Password=pw-1', host: 'db1' })).toEqual([
      'db1',
      'db1',
    ]);
    expect(named({ database: 'password=pw-1' })).toEqual([
      'database',
      'database',
    ]);
    expect(named({ database: 'Shop 7', password: 'pw-1' })[1]).toBe('Shop 7');
  });

  it('says with which setting a certificate is taken as it is', () => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        { provide: DfDataMaskingApiService, useValue: { scan, overview } },
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const failed = jest.fn();
    TestBed.inject(ConnectService)
      .connect(
        { values: { database: 'shop', password: 'pw-1' } } as never,
        'pgsql'
      )
      .subscribe({ error: failed });
    http.expectOne(({ method }) => method === 'GET').flush({ resource: [] });
    http
      .expectOne(({ method }) => method === 'POST')
      .flush({ resource: [{ id: 7 }] });
    http
      .expectOne(({ url }) => url.endsWith('/_table'))
      .flush(
        {
          error: { message: 'pw-1: root certificate file "x" does not exist' },
        },
        {
          status: 500,
          statusText: 'No',
          headers: { 'X-DreamFactory-Trace-Id': 'abc-1' },
        }
      );
    http.expectOne(({ method }) => method === 'DELETE').flush({});
    expect(failed).toHaveBeenCalledWith({
      id: 'certificate',
      text: '••••••••: root certificate file "x" does not exist',
      trust: { sslmode: 'require' },
      trace: 'abc-1',
    });
  });
});
