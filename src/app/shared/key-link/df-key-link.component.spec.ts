import { Clipboard } from '@angular/cdk/clipboard';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { DfServerAddressService } from '../access/df-server-address.service';
import { DfPeopleService } from '../rules/people.service';
import { DfSystemConfigDataService } from '../services/df-system-config-data.service';
import { DfKeyLinkListComponent } from './df-key-link-list.component';
import { DfKeyLinkComponent } from './df-key-link.component';
import { DfKeyLinksService } from './df-key-links.service';

const LINKS = '/api/v2/system/key_link';
const LINK = {
  id: 4,
  appId: 7,
  state: 'open',
  madeBy: null,
  madeAt: '2026-12-27 08:00:00',
  expiresAt: '2026-12-28 08:00:00',
  openedAt: null,
  endedAt: null,
};

describe('Links that show a key once', () => {
  const copy = jest.fn(() => true);
  const onlyHere = signal(false);
  const address = signal<string | null>(null);
  const setup = (
    keyLinks?: boolean,
    receiverPage?: boolean,
    rules: object = {}
  ) => {
    onlyHere.set(false);
    address.set(null);
    copy.mockClear();
    TestBed.configureTestingModule({
      imports: [
        HttpClientTestingModule,
        MatSnackBarModule,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        { provide: Clipboard, useValue: { copy } },
        {
          provide: DfServerAddressService,
          useValue: {
            load: () => of(null),
            loaded: signal(true),
            proposal: signal(null),
            address,
            onlyHere,
            origin: () => window.location.origin,
            forOthers: () => 'https://YOUR_SERVER',
          },
        },
        {
          provide: DfPeopleService,
          useValue: {
            available: signal(true),
            all: () =>
              of([{ id: 3, name: 'Maya Ortiz', email: 'maya@example.org' }]),
          },
        },
        {
          provide: DfSystemConfigDataService,
          useValue: {
            environment$: of({
              platform: { keyLinks, rules: { receiverPage, ...rules } },
            }),
          },
        },
      ],
    });
    return TestBed.inject(HttpTestingController);
  };
  const find = (root: HTMLElement, id: string) =>
    root.querySelector<HTMLElement>(`[data-testid="${id}"]`);

  it('shows rows to whoever opens it only when somebody says so', () => {
    const http = setup(true, true);
    const fixture = TestBed.createComponent(DfKeyLinkComponent);
    const el: HTMLElement = fixture.nativeElement;
    const body = () => {
      find(el, 'key-link-make')?.click();
      const made = http.expectOne(LINKS);
      made.flush({ id: 4, token: 'T', expiresAt: LINK.expiresAt });
      return made.request.body.show;
    };
    fixture.componentRef.setInput('keyId', 7);
    fixture.detectChanges();
    expect(body()).toEqual(['file']);
    fixture.componentRef.setInput('keyId', 8);
    fixture.detectChanges();
    find(el, 'key-link-rows')?.click();
    expect(body()).toEqual(['rows', 'file']);
  });

  it('makes one, and copies its address', () => {
    const http = setup(true);
    const fixture = TestBed.createComponent(DfKeyLinkComponent);
    const el: HTMLElement = fixture.nativeElement;
    fixture.componentRef.setInput('keyId', 7);
    fixture.componentRef.setInput('secret', 'one');
    fixture.detectChanges();
    const sent = jest.fn();
    fixture.componentInstance.sent.subscribe(sent);
    find(el, 'key-link-make')!.click();
    const made = http.expectOne(LINKS);
    expect(made.request.body).toEqual({ appId: 7, validFor: '24h' });
    made.flush({ id: 4, token: 'T0ken', expiresAt: LINK.expiresAt });
    fixture.detectChanges();
    find(el, 'key-link-copy')!.click();
    expect(copy).toHaveBeenCalledWith(
      `${window.location.origin}${window.location.pathname}#/key/T0ken`
    );
    expect(sent).toHaveBeenCalledWith('copied');
    fixture.detectChanges();
    expect(find(el, 'key-link-says')!.textContent).toContain('keyLink.copied');
    // Somebody opened it, so there is nothing left to copy.
    window.dispatchEvent(new Event('focus'));
    http
      .expectOne(req => req.url === LINKS)
      .flush({
        resource: [
          { ...LINK, state: 'opened', openedAt: '2026-12-27 09:00:00' },
        ],
      });
    fixture.detectChanges();
    expect(find(el, 'key-link-says')!.textContent).toContain('keyLink.opened');
    expect(find(el, 'key-link-address')).toBeNull();
    find(el, 'key-link-make')!.click();
    http
      .expectOne(LINKS)
      .flush({ id: 5, token: 'T1ken', expiresAt: LINK.expiresAt });
    fixture.detectChanges();
    expect(find(el, 'key-link-address')).not.toBeNull();
    // It was for the key of before.
    fixture.componentRef.setInput('secret', 'two');
    fixture.detectChanges();
    expect(find(el, 'key-link-address')).toBeNull();
  });

  const type = (el: HTMLElement, id: string, value: string) => {
    const field = find(el, id) as HTMLInputElement;
    field.value = value;
    field.dispatchEvent(new Event('input'));
  };

  it('says for whom it is, and mails it where mail works', () => {
    const http = setup(true, true, { linkNames: true, mail: 'ready' });
    const fixture = TestBed.createComponent(DfKeyLinkComponent);
    const el: HTMLElement = fixture.nativeElement;
    fixture.componentRef.setInput('keyId', 7);
    fixture.detectChanges();
    expect(find(el, 'key-link-what')?.textContent).toContain('keyLink.what');
    type(el, 'key-link-mail', 'Maya@example.org');
    find(el, 'key-link-make')?.click();
    const made = http.expectOne(LINKS);
    expect(made.request.body).toMatchObject({
      forWhom: 'Maya Ortiz',
      mailTo: [3],
    });
    made.flush({
      id: 4,
      token: 'T',
      expiresAt: LINK.expiresAt,
      mailed: [3],
      notMailed: [],
    });
    fixture.detectChanges();
    expect(el.textContent).toContain('keyLink.mailed');
    // The next one is for somebody else.
    fixture.componentInstance.another();
    fixture.detectChanges();
    expect((find(el, 'key-link-for') as HTMLInputElement).value).toBe('');
    type(el, 'key-link-for', 'Night shift');
    find(el, 'key-link-make')?.click();
    const next = http.expectOne(LINKS).request.body;
    expect(next.forWhom).toBe('Night shift');
    expect(next.mailTo).toBeUndefined();
  });

  it('asks for neither on a server that keeps no names and sends no mail', () => {
    setup(true, true);
    const fixture = TestBed.createComponent(DfKeyLinkComponent);
    fixture.componentRef.setInput('keyId', 7);
    fixture.detectChanges();
    expect(find(fixture.nativeElement, 'key-link-for')).toBeNull();
    expect(find(fixture.nativeElement, 'key-link-mail')).toBeNull();
  });

  it('makes one without the address others use, and says what it lacks', () => {
    const http = setup(true, true);
    onlyHere.set(true);
    const fixture = TestBed.createComponent(DfKeyLinkComponent);
    const el: HTMLElement = fixture.nativeElement;
    fixture.componentRef.setInput('keyId', 7);
    fixture.detectChanges();
    expect(find(el, 'key-link-only-here')).toBeNull();
    find(el, 'key-link-make')?.click();
    http
      .expectOne(LINKS)
      .flush({ id: 4, token: 'T', expiresAt: LINK.expiresAt });
    fixture.detectChanges();
    expect(find(el, 'key-link-only-here')).not.toBeNull();
    // Saved on the page around it: the link of before has it.
    onlyHere.set(false);
    address.set('https://api.test');
    fixture.detectChanges();
    expect(find(el, 'key-link-only-here')).toBeNull();
  });

  it('has the form for somebody else as soon as there is a link', () => {
    const http = setup(true, true, { linkNames: true });
    const fixture = TestBed.createComponent(DfKeyLinkComponent);
    const el: HTMLElement = fixture.nativeElement;
    fixture.componentRef.setInput('keyId', 7);
    fixture.detectChanges();
    expect(find(el, 'key-link-more')).toBeNull();
    for (const [i, who] of ['Day shift', 'Night shift'].entries()) {
      type(el, 'key-link-for', who);
      find(el, 'key-link-make')?.click();
      const made = http.expectOne(LINKS);
      expect(made.request.body.forWhom).toBe(who);
      made.flush({ id: i, token: `T${i}`, expiresAt: LINK.expiresAt });
      fixture.detectChanges();
      find(el, 'key-link-more')?.click();
      fixture.detectChanges();
      expect((find(el, 'key-link-for') as HTMLInputElement).value).toBe('');
    }
  });

  it('is there only where the server has it and the person may', () => {
    const http = setup();
    const service = TestBed.inject(DfKeyLinksService);
    expect([service.on(), service.known()]).toEqual([false, false]);
    TestBed.resetTestingModule();
    const other = setup(true);
    const links = TestBed.inject(DfKeyLinksService);
    expect(links.on()).toBe(true);
    links.make(7, '1h').subscribe({ error: () => undefined });
    other.expectOne(LINKS).flush({}, { status: 403, statusText: 'x' });
    expect(links.on()).toBe(false);
    http.verify();
  });

  it('lists them, and shows what became of one that is ended', () => {
    const http = setup(false);
    const fixture = TestBed.createComponent(DfKeyLinkListComponent);
    const el: HTMLElement = fixture.nativeElement;
    const list = () => http.expectOne(req => req.url === LINKS);
    fixture.componentRef.setInput('keyId', 7);
    fixture.detectChanges();
    list().flush({ resource: [LINK] });
    fixture.detectChanges();
    window.dispatchEvent(new Event('focus'));
    list().flush({ resource: [LINK] });
    find(el, 'key-link-end')!.click();
    // Somebody was faster.
    http
      .expectOne(`${LINKS}/4`)
      .flush({ ...LINK, state: 'opened', openedAt: '2026-12-27 09:00:00' });
    fixture.detectChanges();
    expect(find(el, 'key-link-end')).toBeNull();
    const replace = jest.fn();
    fixture.componentInstance.replace.subscribe(replace);
    find(el, 'key-link-wrong-person')!.click();
    expect(replace).toHaveBeenCalled();
  });

  it('asks for nothing on a server without links', () => {
    const http = setup();
    const fixture = TestBed.createComponent(DfKeyLinkListComponent);
    fixture.componentRef.setInput('keyId', 7);
    fixture.detectChanges();
    http.expectNone(req => req.url === LINKS);
    expect(fixture.nativeElement.textContent).toBe('');
  });
});
