import { Clipboard } from '@angular/cdk/clipboard';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { ActivatedRoute } from '@angular/router';
import { TranslocoService, TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { DfSystemConfigDataService } from '../services/df-system-config-data.service';
import { DfServerAddressService } from './df-server-address.service';
import { MASK } from '../utilities/mask';
import { DfCopyTextsComponent } from './df-copy-texts.component';
import { fetchFor } from './sample-code';

const KEY = 'ab'.repeat(32);

describe('DfCopyTextsComponent', () => {
  const copy = jest.fn();
  afterEach(() => localStorage.clear());
  const open = () => {
    copy.mockReset().mockReturnValue(true);
    TestBed.configureTestingModule({
      imports: [
        DfCopyTextsComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        { provide: Clipboard, useValue: { copy } },
        { provide: ActivatedRoute, useValue: {} },
      ],
    });
    const fixture = TestBed.createComponent(DfCopyTextsComponent);
    fixture.componentRef.setInput('texts', [
      { id: 'curl', text: `curl ${KEY}` },
      {
        id: 'javascript',
        text: fetchFor('https://api/api/v2/claims', KEY),
        url: 'https://api/api/v2/claims',
      },
    ]);
    fixture.componentRef.setInput('secret', KEY);
    fixture.componentRef.setInput('covered', true);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const find = (id: string) =>
      el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    return { fixture, find, el };
  };

  const withLinks = () => {
    TestBed.overrideProvider(DfSystemConfigDataService, {
      useValue: {
        environment$: of({
          platform: { keyLinks: true, accessStatusCodes: 'standard' },
        }),
      },
    });
    const opened = open();
    opened.fixture.componentRef.setInput('keyId', 7);
    return opened;
  };
  const knownAddress = () =>
    TestBed.inject(DfServerAddressService).address.set('https://a.test');
  const noAddress = () =>
    TestBed.inject(HttpTestingController)
      .expectOne('/api/v2/system/custom')
      .flush({ resource: [] });

  it('covers the key on screen and copies the real text', () => {
    const { find, el } = open();
    expect(find('copy-text')?.textContent).toBe(`curl ${MASK}`);
    expect(el.innerHTML).not.toContain(KEY);
    find('copy-text-copy')?.click();
    expect(copy).toHaveBeenCalledWith(`curl ${KEY}`);
  });

  it('has the address that was saved for the server', () => {
    const { fixture, find } = open();
    const http = TestBed.inject(HttpTestingController);
    const page = window.location.origin;
    const transloco = TestBed.inject(TranslocoService);
    const translate = transloco.translate.bind(transloco);
    jest
      .spyOn(transloco, 'translate')
      .mockImplementation((key, params) =>
        key === 'giveAccess.developer.local'
          ? `Put it in place of ${params?.['origin']}.`
          : translate(key, params)
      );
    fixture.componentRef.setInput('texts', [
      {
        id: 'curl',
        text: `curl ${page}/api/v2\nPut it in place of ${page}.\n-H x`,
      },
    ]);
    http.expectOne('/api/v2/system/custom').flush({
      resource: [
        { name: 'ui_server_address', value: { origin: 'https://api.test' } },
      ],
    });
    fixture.detectChanges();
    find('copy-text-copy')?.click();
    expect(copy).toHaveBeenCalledWith('curl https://api.test/api/v2\n-H x');
    // It was asked for once; the settings page has it now.
    expect(find('server-address')).toBeNull();
  });

  it('names two ways: to try it with the key, to send it without', () => {
    const { fixture, find } = open();
    knownAddress();
    // Nothing to send yet, so there is one way.
    expect(find('copy-texts-way')).toBeNull();
    const curl = { id: 'curl', text: `curl ${KEY}` };
    const developer = { id: 'developer', text: `Header: ${KEY}` };
    fixture.componentRef.setInput('texts', [curl, developer]);
    fixture.detectChanges();
    expect(find('copy-texts-try')?.textContent).toContain('way.tryKey');
    expect(find('copy-texts-key')).toBeNull();
    find('copy-texts-send')?.querySelector('button')?.click();
    fixture.detectChanges();
    expect(find('copy-text')?.textContent).toContain('YOUR_API_KEY');
    expect(find('copy-texts-key')?.textContent).toContain('texts.apart');
    fixture.componentRef.setInput('secret', '');
    fixture.componentRef.setInput('texts', [{ ...developer }, { ...curl }]);
    fixture.detectChanges();
    const names = Array.from(find('copy-texts-way')!.children).map(way =>
      way.textContent?.trim().split('.').pop()
    );
    expect(names).toEqual(['send', 'try']);
  });

  it('keeps the key out of a text for others', () => {
    const { fixture, find } = open();
    knownAddress();
    fixture.componentRef.setInput('texts', [
      { id: 'developer', text: `Header: ${KEY}\ncurl ${KEY}` },
    ]);
    const left = jest.fn();
    fixture.componentInstance.keyLeft.subscribe(left);
    fixture.detectChanges();
    find('copy-text-copy')?.click();
    expect(copy).toHaveBeenLastCalledWith(
      'Header: YOUR_API_KEY\nen.giveAccess.texts.comesApart\ncurl YOUR_API_KEY'
    );
    expect(left).not.toHaveBeenCalled();
    find('copy-text-copy-key')?.click();
    expect(copy).toHaveBeenLastCalledWith(KEY);
    expect(left).toHaveBeenCalledTimes(1);
  });

  it('has the message first, with a gap for the address and the question below', () => {
    const { fixture, find, el } = open();
    const http = TestBed.inject(HttpTestingController);
    fixture.componentRef.setInput('primary', true);
    fixture.componentRef.setInput('texts', [
      { id: 'developer', text: `${window.location.origin} ${KEY}` },
    ]);
    fixture.detectChanges();
    // Nobody has said yet whether it is known.
    expect(find('copy-text')).toBeNull();
    http.expectOne('/api/v2/system/custom').flush({ resource: [] });
    fixture.detectChanges();
    expect(find('copy-text')?.textContent).toContain('https://YOUR_SERVER');
    const all = Array.from(el.querySelectorAll('[data-testid]'));
    expect(all.indexOf(find('copy-text')!)).toBeLessThan(
      all.indexOf(find('server-address-input')!)
    );
    // It can go as it is.
    find('copy-text-copy')?.click();
    expect(copy.mock.lastCall[0]).toContain('https://YOUR_SERVER');

    TestBed.inject(DfServerAddressService).save('https://api.test').subscribe();
    http.expectOne('/api/v2/system/custom').flush({});
    fixture.detectChanges();
    expect(find('server-address-input')).toBeNull();
    expect(find('copy-text')?.textContent).toContain('https://api.test');
    expect(find('copy-text-copy')?.textContent).toContain('copy.developer');
  });

  it('asks for the address once, and keeps a way back to the question', () => {
    const { fixture, find } = withLinks();
    fixture.componentRef.setInput('primary', true);
    fixture.componentRef.setInput('texts', [
      { id: 'developer', text: `${window.location.origin}/api/v2 ${KEY}` },
    ]);
    noAddress();
    fixture.detectChanges();
    const filled = (id: string) =>
      find(id)?.classList.contains('mat-mdc-unelevated-button');
    expect(filled('copy-text-copy')).toBe(true);
    expect(filled('server-address-save')).toBe(false);
    expect(find('copy-texts-link')).not.toBeNull();
    find('server-address-leave')?.click();
    fixture.detectChanges();
    expect(find('server-address-input')).toBeNull();
    // The same on every other page that has such a text.
    expect(TestBed.inject(DfServerAddressService).left()).toBe(true);
    find('server-address-enter')?.click();
    fixture.detectChanges();
    expect(find('server-address-input')).not.toBeNull();
  });

  it('copies what is shown', () => {
    const { fixture, find } = open();
    fixture.componentInstance.choose('javascript');
    fixture.detectChanges();
    find('copy-text-copy')?.click();
    expect(copy.mock.lastCall[0]).toContain(
      'await fetch("https://api/api/v2/claims"'
    );
    expect(fixture.componentInstance.copied()).toEqual(new Set(['text']));
    fixture.componentInstance.choose('curl');
    expect(fixture.componentInstance.copied().size).toBe(0);
  });

  it('signs a person in on a web page, without the key', () => {
    const { fixture, find } = open();
    fixture.componentInstance.choose('web');
    fixture.componentInstance.chooseWeb('signIn');
    fixture.detectChanges();
    expect(find('copy-texts-where')?.querySelectorAll('a')).toHaveLength(2);
    find('copy-text-copy')?.click();
    const code = copy.mock.lastCall[0];
    expect(code).toContain('call("https://api/api/v2/user/session"');
    expect(code).toContain('"X-DreamFactory-Session-Token": session_token');
    expect(code).toContain('401 not signed in or not allowed');
    expect(code).not.toContain(KEY);
  });

  it('has the key in a page only to try it', () => {
    const { fixture, find } = open();
    fixture.componentInstance.choose('web');
    fixture.detectChanges();
    expect(find('copy-texts-where')?.querySelector('a')).toBeNull();
    find('copy-text-copy')?.click();
    expect(copy.mock.lastCall[0]).toContain(KEY);
  });

  it('says when what was copied is out of date', () => {
    const { fixture, find } = open();
    find('copy-text-copy')?.click();
    fixture.detectChanges();
    expect(find('copy-texts-outdated')).toBeNull();
    fixture.componentRef.setInput('texts', [
      { id: 'curl', text: 'curl other' },
      { id: 'javascript', text: 'fetch' },
    ]);
    fixture.componentInstance.choose('javascript');
    fixture.detectChanges();
    find('copy-texts-outdated')?.querySelector('button')?.click();
    fixture.detectChanges();
    expect(copy).toHaveBeenLastCalledWith('curl other');
    expect(find('copy-texts-outdated')).toBeNull();
  });

  it('hands over the text for a developer only when it is complete', () => {
    const { fixture, find } = open();
    knownAddress();
    fixture.componentRef.setInput('texts', [
      { id: 'developer', text: 'Hello' },
      { id: 'curl', text: 'curl' },
    ]);
    fixture.componentRef.setInput('lacks', 'failed');
    fixture.detectChanges();
    expect((find('copy-text-copy') as HTMLButtonElement).disabled).toBe(true);
    const again = jest.fn();
    fixture.componentInstance.again.subscribe(again);
    find('copy-texts-lacks')?.querySelector('button')?.click();
    expect(again).toHaveBeenCalled();
    fixture.componentRef.setInput('lacks', null);
    fixture.detectChanges();
    expect(find('copy-texts-lacks')).toBeNull();
    find('copy-text-copy')?.click();
    expect(copy).toHaveBeenCalledWith('Hello');
  });

  it('has a link for the key beside the message, each with its own copied state', () => {
    TestBed.overrideProvider(DfSystemConfigDataService, {
      useValue: {
        environment$: of({
          platform: { keyLinks: true, accessStatusCodes: 'standard' },
        }),
      },
    });
    const { fixture, find } = open();
    const http = TestBed.inject(HttpTestingController);
    fixture.componentRef.setInput('keyId', 7);
    fixture.componentRef.setInput('texts', [
      { id: 'developer', text: `Header: ${KEY}` },
    ]);
    http.expectOne('/api/v2/system/custom').flush({
      resource: [
        { name: 'ui_server_address', value: { origin: 'https://a.test' } },
      ],
    });
    fixture.detectChanges();
    expect(find('copy-texts-key')).toBeNull();
    find('key-link-make')?.click();
    http
      .expectOne(req => req.url === '/api/v2/system/key_link')
      .flush({ id: 1, token: 'T0ken', expiresAt: '2026-12-28 08:00:00' });
    fixture.detectChanges();
    find('key-link-copy')?.click();
    fixture.detectChanges();
    expect(find('key-link-copy')?.textContent).toContain('copied');
    find('copy-text-copy')?.click();
    fixture.detectChanges();
    expect(find('key-link-copy')?.textContent).toContain('copied');
    expect(find('copy-text-copy')?.textContent).toContain('copied');
    // With another address it is another link.
    TestBed.inject(DfServerAddressService).address.set('https://api.test');
    fixture.detectChanges();
    fixture.detectChanges();
    expect(find('key-link-address')?.textContent).toContain('https://api.test');
    expect(find('key-link-copy')?.textContent).toContain('keyLink.copy');
  });

  it('gives message and link in one press on a phone', async () => {
    const matches = window.matchMedia;
    window.matchMedia = (() => ({
      matches: true,
      addListener: () => undefined,
      removeListener: () => undefined,
    })) as never;
    TestBed.overrideProvider(DfSystemConfigDataService, {
      useValue: {
        environment$: of({
          platform: { keyLinks: true, accessStatusCodes: 'standard' },
        }),
      },
    });
    const { fixture, find } = open();
    window.matchMedia = matches;
    const http = TestBed.inject(HttpTestingController);
    fixture.componentRef.setInput('keyId', 7);
    fixture.componentRef.setInput('texts', [
      { id: 'developer', text: `Header: ${KEY}` },
    ]);
    TestBed.inject(DfServerAddressService).address.set('https://a.test');
    fixture.detectChanges();
    find('copy-text-together')?.click();
    http
      .expectOne(req => req.url === '/api/v2/system/key_link')
      .flush({ id: 1, token: 'T0ken', expiresAt: '2026-12-28 08:00:00' });
    await new Promise(done => setTimeout(done));
    fixture.detectChanges();
    const text = copy.mock.lastCall[0];
    expect(text).toContain('Header: YOUR_API_KEY');
    expect(text).toContain('texts.behindLink');
    expect(text).not.toContain('comesApart');
    expect(text).not.toContain(KEY);
    expect(find('copy-text-together')?.textContent).toContain('copied');
  });

  it('does not ask for the address of somebody who has it', () => {
    const { fixture, find } = open();
    const http = TestBed.inject(HttpTestingController);
    fixture.componentRef.setInput('asksAddress', false);
    fixture.componentRef.setInput('texts', [
      { id: 'developer', text: `Header: ${KEY}` },
    ]);
    fixture.detectChanges();
    http.match('/api/v2/system/custom').forEach(r => r.flush({ resource: [] }));
    fixture.detectChanges();
    expect(find('server-address-input')).toBeNull();
  });

  it('keeps a hand-over open until somebody has said the address', () => {
    const { fixture } = open();
    const http = TestBed.inject(HttpTestingController);
    const server = TestBed.inject(DfServerAddressService);
    const saved = () =>
      http.expectOne(
        req => req.method !== 'GET' && req.url === '/api/v2/system/custom'
      );
    fixture.componentRef.setInput('keyId', 7);
    server.wait(7);
    http.expectOne('/api/v2/system/custom').flush({ resource: [] });
    const { value } = saved().request.body.resource[0];
    expect(value).toMatchObject({ origin: '', waiting: [7] });
    expect(server.waiting()).toEqual([7]);
    server.wait(7, false);
    expect(server.waiting()).toEqual([]);
  });
});
