import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialogModule } from '@angular/material/dialog';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { DfPaidReadsService } from 'src/app/shared/live/paid-reads.service';
import { HandedOver } from 'src/app/shared/shell/doors';
import { DfFirstPageComponent } from './df-first-page.component';

/* eslint-disable @typescript-eslint/no-var-requires */
const EN = require('../../assets/i18n/en.json');
const DRAFT = require('../../assets/i18n/draft/en.json');
/* eslint-enable @typescript-eslint/no-var-requires */

describe('DfFirstPageComponent', () => {
  let fixture: ComponentFixture<DfFirstPageComponent>;
  let http: HttpTestingController;
  const page = () => fixture.nativeElement as HTMLElement;
  const at = <T extends HTMLElement>(id: string) =>
    page().querySelector<T>(`[data-testid=${id}]`);
  const box = () => at<HTMLTextAreaElement>('first-paste')!;
  const type = (
    field: HTMLInputElement | HTMLTextAreaElement,
    text: string
  ) => {
    field.value = text;
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        DfFirstPageComponent,
        HttpClientTestingModule,
        MatDialogModule,
        MatSnackBarModule,
        NoopAnimationsModule,
        RouterTestingModule.withRoutes([
          { path: '**', component: DfFirstPageComponent },
        ]),
        TranslocoTestingModule.forRoot({
          langs: {
            en: EN,
            'draft/en': DRAFT,
            'rules/en': {},
            'services/en': {},
          },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(DfFirstPageComponent);
    fixture.detectChanges();
    http
      .match(({ url }) => url.endsWith('/service_type'))
      .forEach(one =>
        one.flush({
          resource: [{ name: 'pgsql', label: 'PostgreSQL', group: 'Database' }],
        })
      );
    fixture.detectChanges();
  });

  it('reads a mail and shows what it understood, the password covered', () => {
    type(
      box(),
      'Hi Kim,\nhost claimsdb, port 5432, database claims, user sample, password s3cret'
    );
    const read = at('first-read')!.textContent!;
    for (const said of ['claimsdb', '5432', 'claims', 'sample', 'PostgreSQL']) {
      expect(read).toContain(said);
    }
    expect(at('first-missing')).toBeNull();
    expect(page().innerHTML).not.toContain('s3cret');
  });

  it('shows the mark of a database beside its name', () => {
    const marks = (within: Element) =>
      within.querySelectorAll('df-product-mark').length;
    expect(marks(page().querySelector('.types a')!)).toBe(1);
    type(box(), 'postgres://sample@claimsdb:5432/claims');
    expect(marks(at('first-read')!)).toBe(1);
  });

  it('covers a password in a text that it does not understand', () => {
    type(box(), 'the password is s3cret');
    expect(box().value).toBe('the password is ••••••••');
    // Somebody goes on typing behind the bar.
    type(box(), `${box().value}, user sample, host claimsdb`);
    expect(at('first-read')!.textContent).toContain('claimsdb');
    expect(at('first-password')).toBeNull();
    expect(page().innerHTML).not.toContain('s3cret');
  });

  it('does not take an address before it is typed to its end', () => {
    let shown = '';
    for (const letter of 'postgres://sample:s3cret@claimsdb/claims') {
      type(box(), shown + letter);
      shown = box().value;
    }
    expect(at('first-read')).toBeNull();
    expect(shown).toBe('postgres://sample:••••••••@claimsdb/claims');
    at('first-connect')!.click();
    fixture.detectChanges();
    http
      .expectOne(r => r.method === 'GET' && r.url.endsWith('system/service'))
      .flush({ resource: [] });
    const made = http.expectOne(({ method }) => method === 'POST');
    expect(made.request.body.resource[0].config).toMatchObject({
      host: 'claimsdb',
      database: 'claims',
      password: 's3cret',
    });
  });

  it('asks for the one thing that is missing, and connects with it', () => {
    type(box(), 'port 5432, database claims, user sample, password s3cret');
    expect(at('first-missing')!.textContent).toContain('host');
    at('first-connect')!.click();
    fixture.detectChanges();
    http.expectNone(({ method }) => method === 'POST');
    expect(at('first-missing')!.getAttribute('role')).toBe('alert');

    type(at<HTMLInputElement>('first-host')!, 'claimsdb');
    at('first-connect')!.click();
    http
      .expectOne(r => r.method === 'GET' && r.url.endsWith('system/service'))
      .flush({ resource: [] });
    const made = http.expectOne(({ method }) => method === 'POST');
    expect(made.request.body.resource[0]).toMatchObject({
      type: 'pgsql',
      config: { host: 'claimsdb', port: 5432, password: 's3cret' },
    });
    // What the server repeats of it is covered as well.
    made.flush(
      { error: { message: 'driver: cannot use s3cret here' } },
      { status: 500, statusText: 'Server Error' }
    );
    fixture.detectChanges();
    expect(page().innerHTML).not.toContain('s3cret');
  });

  it('reads a connection that was put into the field for one setting', () => {
    type(box(), 'port 5432, user sample, password s3cret');
    type(
      at<HTMLInputElement>('first-host')!,
      'postgres://other:n3w-one@claimsdb:5433/claims'
    );
    expect(at('first-missing')).toBeNull();
    const read = at('first-read')!.textContent!;
    expect(read).toContain('claimsdb');
    expect(read).toContain('5433');
    expect(page().innerHTML).not.toContain('n3w-one');
  });

  it('leaves a password out of a field that everybody can read', () => {
    type(box(), 'port 5432, user sample, password s3cret');
    const host = at<HTMLInputElement>('first-host')!;
    type(host, 'password: n3w-one');
    expect(host.value).toBe('');
    expect(at('first-left-out')).toBeTruthy();
    type(host, 'claimsdb');
    expect(at('first-left-out')).toBeNull();
  });

  it('takes what it knows along to the form with every field', () => {
    type(box(), 'port 5432, database claims, user sample');
    type(at<HTMLInputElement>('first-host')!, 'claimsdb');
    at('first-all-fields')!.click();
    expect(TestBed.inject(HandedOver).take('connection')).toEqual({
      engine: 'pgsql',
      values: {
        host: 'claimsdb',
        port: 5432,
        database: 'claims',
        username: 'sample',
      },
    });
  });

  it('shows no name of a text for a word that means nothing', () => {
    const { componentInstance: first } = fixture;
    first.connected.set({
      id: 1,
      name: 'shop',
      label: 'Shop',
      tables: ['claims', 'members'],
    });
    first.wish.set('dashboard reads claims and members');
    fixture.detectChanges();
    const words = page().querySelector('.words:not(.box)')!.textContent!;
    expect(words).toContain('and');
    expect(words).not.toContain('draft.');
  });

  const connected = () => {
    fixture.componentInstance.connected.set({
      id: 1,
      name: 'shop',
      label: 'Shop',
      tables: ['claims', 'members'],
    });
    fixture.detectChanges();
  };

  it('reads the rows of a table for a press on its name', () => {
    const ask = jest
      .spyOn(TestBed.inject(DfPaidReadsService), 'ask')
      .mockReturnValue(of(true));
    connected();
    const rows = () =>
      http.match(req => req.url === '/api/v2/shop/_table/claims');
    expect(rows()).toHaveLength(0);
    at('first-rows-claims')?.click();
    fixture.detectChanges();
    expect(ask).toHaveBeenCalledWith(['shop']);
    const [read] = rows();
    expect(read.request.params.get('limit')).toBe('5');
    read.flush({ resource: [{ id: 7, state: 'open' }] });
    fixture.detectChanges();
    expect(at('first-rows-claims')?.getAttribute('aria-expanded')).toBe('true');
    expect(page().querySelector('df-table-rows')?.textContent).toContain(
      'open'
    );
    at('first-rows-claims')?.click();
    fixture.detectChanges();
    expect(page().querySelector('df-table-rows')).toBeNull();
  });

  it('reads none where each read costs money and nobody said yes', () => {
    jest
      .spyOn(TestBed.inject(DfPaidReadsService), 'ask')
      .mockReturnValue(of(false));
    connected();
    at('first-rows-claims')?.click();
    fixture.detectChanges();
    http.expectNone('/api/v2/shop/_table/claims?limit=5');
    expect(page().querySelector('df-table-rows')).toBeNull();
  });

  it('shows how to install a driver that the server lacks', () => {
    const { types } = fixture.componentInstance;
    types()[0].driver = { loaded: false, needs: 'pdo_pgsql' };
    type(
      box(),
      'host claimsdb, port 5432, database claims, user sample, password s3cret'
    );
    expect(at('driver-missing')).not.toBeNull();
    expect(at('first-connect')).toBeNull();
    http
      .expectOne(({ url }) => url.endsWith('/service_type/pgsql'))
      .flush({ driver: { loaded: true } });
    fixture.detectChanges();
    expect(at('driver-missing')).toBeNull();
    expect(at('first-connect')).not.toBeNull();
  });
});
