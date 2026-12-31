import { CUSTOM_ELEMENTS_SCHEMA, signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { EMPTY, NEVER, Observable, of, throwError } from 'rxjs';
import { DfKeyWatchComponent } from '../adf-apps/df-key-watch/df-key-watch.component';
import { aCaller, aChange } from '../shared/calls/calls-testing';
import type { Contact } from '../shared/rules/people.service';
import { DfServerAddressService } from '../shared/access/df-server-address.service';
import { DfServerAddressComponent } from '../shared/access/df-server-address.component';
import { DfRulesService } from '../shared/rules/df-rules.service';
import { DfSnackbarService } from '../shared/services/df-snackbar.service';
import { DfUserDataService } from '../shared/services/df-user-data.service';
import { UserSession } from '../shared/types/user';
import { DfStopKeyComponent } from './df-stop-key.component';
import { DfStopService, From, KeyNow } from './stop.service';

/* eslint-disable @typescript-eslint/no-var-requires */
const langs = {
  en: {
    stop: require('../../assets/i18n/stop/en.json'),
    rules: require('../../assets/i18n/rules/en.json'),
    scopeMap: require('../../assets/i18n/en.json').scopeMap,
  },
};
/* eslint-enable @typescript-eslint/no-var-requires */

const KEY = 'ab12'.repeat(16);
const OWNER = {
  id: 3,
  name: 'Maya Ortiz',
  email: 'maya@example.org',
} as Contact;

describe('DfStopKeyComponent', () => {
  let known: KeyNow | null;
  let book: unknown = null;
  let limited = false;
  const onlyHere = signal(false);
  const service = {
    look: jest.fn(() => of(known)),
    from: jest.fn((): Observable<From | null> => of(null)),
    stop: jest.fn(),
    start: jest.fn(),
    startAgents: jest.fn(),
    before: jest.fn(() => of({ day: null, last: null })),
    tryKey: jest.fn(),
    replace: jest.fn(),
    askReplace: jest.fn(() => of({ hours: 0 })),
    tryOld: jest.fn(),
    mails: signal(false),
    inOne: signal(true),
    canLink: () => true,
    addressOf: () => 'https://x/key#t',
  };

  async function create() {
    TestBed.configureTestingModule({
      imports: [
        DfStopKeyComponent,
        TranslocoTestingModule.forRoot({
          langs,
          preloadLangs: true,
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
        }),
      ],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: DfStopService, useValue: service },
        {
          provide: DfRulesService,
          useValue: {
            book: signal(book),
            state: signal('failed'),
            callers: signal([]),
            apis: signal([]),
            tables: () => ({ state: 'ready', names: [] }),
            readTables: jest.fn(),
          },
        },
        {
          provide: DfServerAddressService,
          useValue: { load: () => of(null), onlyHere, proposal: signal(null) },
        },
        { provide: DfSnackbarService, useValue: { setPageLabel: jest.fn() } },
      ],
    }).overrideComponent(DfStopKeyComponent, {
      remove: { imports: [DfKeyWatchComponent, DfServerAddressComponent] },
      add: { schemas: [CUSTOM_ELEMENTS_SCHEMA] },
    });
    TestBed.inject(DfUserDataService).userData = {
      isSysAdmin: true,
      isRootAdmin: !limited,
      roleId: 5,
    } as UserSession;
    const fixture = TestBed.createComponent(DfStopKeyComponent);
    fixture.componentRef.setInput('keyId', 4);
    const settle = async () => {
      fixture.detectChanges();
      await Promise.resolve();
      await Promise.resolve();
      fixture.detectChanges();
    };
    await settle();
    const get = (id: string) =>
      (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
        `[data-testid="${id}"]`
      );
    return {
      fixture,
      get,
      text: (id: string) =>
        get(id)?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
      press: async (id: string) => {
        get(id)?.click();
        await settle();
      },
    };
  }

  beforeEach(() => {
    jest.clearAllMocks();
    limited = false;
    book = null;
    known = {
      key: aCaller({ name: 'Branch portal', apiKey: KEY }),
      owner: null,
      deputy: null,
      stop: null,
      replaced: null,
      link: null,
      links: [],
      turns: [],
      proofs: [],
      answered: null,
      agents: [],
      running: [],
      tried: null,
      called: null,
    };
    service.stop.mockImplementation(() => {
      known = {
        ...(known as KeyNow),
        key: { ...(known as KeyNow).key, active: false },
        stop: aChange({ type: 'key' }),
      };
      return of(null);
    });
    service.start.mockImplementation(() => {
      known = {
        ...(known as KeyNow),
        key: { ...(known as KeyNow).key, active: true },
      };
      return of(null);
    });
    service.tryKey.mockResolvedValue(403);
  });

  it('says who is hit before the button, by name where one is entered', async () => {
    const page = await create();
    expect(page.text('stop-consequence')).toContain('whoever runs it');
    TestBed.resetTestingModule();
    known = { ...(known as KeyNow), owner: OWNER };
    expect((await create()).text('stop-consequence')).toContain('Maya Ortiz');
  });

  it('takes no call from before the key was made for one of its own', async () => {
    const createdAt = new Date(2026, 10, 3, 12);
    const { key } = known as KeyNow;
    known = { ...(known as KeyNow), key: { ...key, createdAt } };
    const said = async (lastAt: Date) => {
      TestBed.resetTestingModule();
      book = { apis: [], seat: () => null, calls: () => ({ lastAt }) };
      const { fixture } = await create();
      book = null;
      return fixture.nativeElement.textContent as string;
    };
    expect(await said(new Date(2026, 10, 4))).toContain('Last used Nov 4');
    expect(await said(new Date(2026, 10, 2))).not.toContain('Last used');
  });

  it('names the agents that stop with the key', async () => {
    known = { ...(known as KeyNow), running: ['Desk helper'] };
    expect((await create()).text('stop-consequence')).toContain(
      'AI agents that come in with it through Desk helper stop too.'
    );
  });

  it('names the tab of the browser after who uses the key', async () => {
    await create();
    const { setPageLabel } = TestBed.inject(DfSnackbarService);
    expect(setPageLabel).toHaveBeenCalledTimes(1);
    expect(setPageLabel).toHaveBeenCalledWith('/', known?.key.name);
  });

  it('shows how the key begins and never all of it', async () => {
    const { fixture } = await create();
    expect(fixture.nativeElement.innerHTML).toContain('ab12ab12…');
    expect(fixture.nativeElement.innerHTML).not.toContain(KEY);
  });

  it('stops with one press, tries the old key and asks once before it is undone', async () => {
    const page = await create();
    await page.press('stop-confirm');
    expect(service.stop).toHaveBeenCalledWith(4);
    expect(service.tryKey).toHaveBeenCalledWith({ id: 4, apiKey: KEY }, null);
    expect(page.text('stop-tried')).toContain('403');
    service.tryKey.mockResolvedValue(200);
    // Not beside the main button: it does the opposite.
    expect(page.get('stop-undo')?.closest('.words')).not.toBeNull();
    await page.press('stop-undo');
    expect(service.start).not.toHaveBeenCalled();
    expect(page.text('stop-undo-ask')).toContain('works again at once');
    await page.press('stop-undo-no');
    expect(page.get('stop-undo-ask')).toBeNull();
    await page.press('stop-undo');
    await page.press('stop-undo-yes');
    expect(service.start).toHaveBeenCalledWith(4, []);
    expect(page.get('stop-confirm')).not.toBeNull();
  });

  const agent = (name: string, together: boolean) => ({
    id: 9,
    name,
    server: name,
    path: '/ai/mcp/9',
    together,
  });

  it('starts what was stopped with the key, and names what stays down', async () => {
    const stays = agent('Desk helper', false);
    known = {
      ...(known as KeyNow),
      key: { ...(known as KeyNow).key, active: false },
      stop: aChange({ type: 'key' }),
      agents: [agent('Claims helper', true), stays],
    };
    service.start.mockImplementation(() => {
      known = {
        ...(known as KeyNow),
        key: { ...(known as KeyNow).key, active: true },
        agents: [stays],
      };
      return of(null);
    });
    const page = await create();
    expect(page.text('stop-stopped')).not.toContain('Desk helper');
    await page.press('stop-undo');
    expect(page.text('stop-undo-ask')).toContain('Claims helper');
    await page.press('stop-undo-yes');
    expect(service.start.mock.calls[0][1]).toHaveLength(2);
    expect(page.text('stop-key')).toContain('Desk helper does not');
    service.startAgents.mockReturnValue(of([]));
    known = { ...(known as KeyNow), agents: [] };
    await page.press('stop-start-agent');
    expect(service.startAgents).toHaveBeenCalledWith([stays]);
    expect(page.get('stop-agent-down')).toBeNull();
  });

  it('shows the proof and what happened to whoever comes back', async () => {
    known = {
      ...(known as KeyNow),
      key: { ...(known as KeyNow).key, active: false },
      stop: aChange({ type: 'key', at: new Date(0) }),
      turns: [{ what: 'stopped', at: new Date() }],
      proofs: [{ at: new Date(), status: 403 }],
    };
    const page = await create();
    expect(service.tryKey).not.toHaveBeenCalled();
    expect(page.text('stop-tried')).toContain('refused, 403');
    expect(page.text('stop-steps')).toMatch(
      /Stopped.*Old key tried: refused, 403/
    );
  });

  it('says before a link is shared that it opens once, and for whom', async () => {
    const link = {
      id: 1,
      state: 'open',
      madeAt: '2099-01-01 00:00:00',
      openedAt: null,
    } as never;
    known = {
      ...(known as KeyNow),
      replaced: aChange({ type: 'key', at: new Date() }),
      link,
      links: [link],
    };
    service.replace.mockReturnValue(
      of({
        apiKey: '',
        link: { id: 1, token: 'T', expiresAt: '2099-01-02 00:00:00' },
      })
    );
    const { fixture, text, get } = await create();
    fixture.componentInstance.made.set({
      apiKey: '',
      link: { id: 1, token: 'T', expiresAt: '2099-01-02 00:00:00' },
    } as never);
    fixture.detectChanges();
    expect(get('stop-share')).not.toBeNull();
    expect(text('stop-share-note')).toMatch(/once, to whoever opens it first/);
    expect(text('stop-share-note')).toContain('one link for each');
  });

  it('lets a link leave without the address others use', async () => {
    const link = { id: 1, token: 'T', expiresAt: '2099-01-02 00:00:00' };
    known = {
      ...(known as KeyNow),
      replaced: aChange({ type: 'key', at: new Date() }),
    };
    onlyHere.set(true);
    const { fixture, press } = await create();
    fixture.componentInstance.made.set({ apiKey: '', link } as never);
    const copy = jest
      .spyOn(fixture.componentInstance, 'copy')
      .mockReturnValue(true);
    fixture.detectChanges();
    await press('stop-share');
    onlyHere.set(false);
    expect(copy).toHaveBeenCalledWith('https://x/key#t');
  });

  describe('what the key reaches', () => {
    const reach = async (key: Partial<KeyNow['key']>) => {
      known = {
        ...(known as KeyNow),
        key: { ...(known as KeyNow).key, ...key },
      };
      const page = await create();
      return page.text('stop-key');
    };

    it('is nothing where its role allows nothing', async () => {
      expect(await reach({ rows: [] })).toContain(langs.en.stop.reach.nothing);
    });

    it('is not nothing where some APIs are not in the list', async () => {
      const rowsOf = (service: string | null) => ({
        rows: [{ service, component: '*', verbMask: 1, requestorMask: 3 }],
      });
      const { nothing } = langs.en.stop.reach;
      const { unseenOne, unseenEvery } = langs.en.scopeMap;
      // The rules were read, and have no API that it reaches.
      book = {
        apis: [],
        seat: () => ({ callers: [] }),
        calls: () => null,
      };
      expect(await reach(rowsOf(null))).toContain(nothing);
      for (const [service, says] of [
        ['#7', unseenOne],
        [null, unseenEvery],
      ]) {
        TestBed.resetTestingModule();
        limited = true;
        const text = await reach(rowsOf(service));
        expect(text).toContain(says);
        expect(text).not.toContain(nothing);
      }
    });

    it('is not known where the role or the APIs could not be read', async () => {
      for (const key of [{}, { rows: [], accessKnown: false }]) {
        const text = await reach(key);
        expect(text).toContain(langs.en.stop.reach.notKnown);
        expect(text).not.toContain(langs.en.stop.reach.nothing);
        TestBed.resetTestingModule();
      }
    });
  });

  it('does not say that nobody called when the calls were not read', async () => {
    const link = {
      id: 1,
      state: 'opened',
      madeAt: '2099-01-01 00:00:00',
      openedAt: '2099-01-01 01:00:00',
    } as never;
    known = {
      ...(known as KeyNow),
      replaced: aChange({ type: 'key', at: new Date() }),
      link,
      links: [link],
    };
    const { fetched, on } = langs.en.stop.waiting;
    const said = fetched.replace('{{name}}', 'Branch portal');
    expect((await create()).text('stop-waiting')).toContain(said);

    TestBed.resetTestingModule();
    known = { ...known, unread: ['calls'] };
    const page = await create();
    expect(page.text('stop-waiting')).not.toContain(said);
    expect(page.text('stop-waiting')).toContain(on);
    expect(page.text('stop-steps')).toContain(
      langs.en.stop.steps.callsNotKnown
    );
  });

  it('asks once before it is replaced, and then tries both keys', async () => {
    known = {
      ...(known as KeyNow),
      key: { ...(known as KeyNow).key, active: false },
      stop: aChange({ type: 'key' }),
    };
    const page = await create();
    service.askReplace.mockReturnValueOnce(EMPTY);
    await page.press('stop-replace');
    expect(service.replace).not.toHaveBeenCalled();

    service.replace.mockImplementation(() => {
      known = {
        ...(known as KeyNow),
        key: { ...(known as KeyNow).key, active: true, apiKey: 'new' },
        replaced: aChange({ type: 'key', at: new Date() }),
      };
      return of({ apiKey: 'new', link: null, mailed: [], notMailed: [] });
    });
    service.tryOld.mockResolvedValue(400);
    service.tryKey.mockResolvedValue(200);
    await page.press('stop-replace');
    expect(service.askReplace).toHaveBeenLastCalledWith({
      id: 4,
      name: 'Branch portal',
    });
    expect(service.replace).toHaveBeenCalledTimes(1);
    expect(service.tryOld).toHaveBeenCalledWith(KEY, null);
    expect(service.tryKey).toHaveBeenLastCalledWith(
      { id: 4, apiKey: 'new' },
      null
    );
    expect(page.text('stop-waiting')).toContain('The new key is on.');
    expect(page.text('stop-steps')).toContain('Old key tried: refused, 400');
    expect(page.text('stop-steps')).toContain('New key tried: answered, 200');
  });

  it.each([
    [
      { calls: 39, placed: 23, addresses: ['10.0.0.1'] },
      '39 calls in 7 days: 23 from one address, 10.0.0.1, and 16 without a recorded address.',
    ],
    [
      { calls: 39, placed: 23, addresses: ['10.0.0.1', '10.0.0.2'] },
      '39 calls in 7 days: 23 from 2 addresses, most from 10.0.0.1, and 16 without a recorded address.',
    ],
    [
      { calls: 5, placed: 0, addresses: [] },
      '5 calls in 7 days, none with a recorded address.',
    ],
    [
      { calls: null, placed: 5, addresses: ['10.0.0.1'] },
      '5 calls in 7 days have a recorded address, most of them 10.0.0.1.',
    ],
    [
      { calls: 23, placed: 23, addresses: ['10.0.0.1'] },
      'All 23 calls in 7 days came from one address, 10.0.0.1.',
    ],
  ])('says "all" only where every address is known: %j', async (from, said) => {
    service.from.mockReturnValueOnce(of({ ...from, shared: false }));
    expect((await create()).text('stop-from')).toBe(said);
  });

  it('does not say "refused" when the old key still got an answer', async () => {
    service.tryKey.mockResolvedValue(200);
    const page = await create();
    await page.press('stop-confirm');
    expect(page.get('stop-stopped')?.innerHTML).not.toContain(
      'class="square on"'
    );
    expect(page.text('stop-tried')).toContain('200');
  });

  it('says that nothing was stopped when the server did not do it', async () => {
    service.stop.mockReturnValue(throwError(() => new Error('down')));
    const page = await create();
    await page.press('stop-confirm');
    expect(page.get('stop-error')).not.toBeNull();
    expect(page.get('stop-stopped')).toBeNull();
    expect(service.tryKey).not.toHaveBeenCalled();
  });

  it('is pressed once, however often somebody taps', async () => {
    service.stop.mockReturnValue(NEVER);
    const page = await create();
    await page.press('stop-confirm');
    await page.press('stop-confirm');
    expect(service.stop).toHaveBeenCalledTimes(1);
  });

  it('takes the second half of a double click for nothing', async () => {
    const page = await create();
    await page.press('stop-confirm');
    // Another page stands under the pointer by now.
    for (const id of ['stop-replace', 'stop-undo']) {
      page.get(id)?.dispatchEvent(new MouseEvent('click', { detail: 2 }));
    }
    expect(service.start).not.toHaveBeenCalled();
    expect(page.get('stop-stopped')).not.toBeNull();
    await page.press('stop-undo');
    page
      .get('stop-undo-yes')
      ?.dispatchEvent(new MouseEvent('click', { detail: 2 }));
    expect(service.start).not.toHaveBeenCalled();
    await page.press('stop-undo-yes');
    expect(service.start).toHaveBeenCalledTimes(1);
  });

  it('says that a key is not here, or could not be read', async () => {
    known = null;
    const page = await create();
    expect(page.fixture.nativeElement.textContent).not.toContain('Branch');
    expect(page.get('stop-confirm')).toBeNull();
    TestBed.resetTestingModule();
    service.look.mockReturnValueOnce(throwError(() => new Error('down')));
    expect((await create()).get('stop-again')).not.toBeNull();
  });
});
