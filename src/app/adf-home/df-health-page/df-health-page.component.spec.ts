import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { DfNewsService } from '../../shared/news/df-news.service';
import { DfPaidReadsService } from '../../shared/live/paid-reads.service';
import { DfRulesService } from '../../shared/rules/df-rules.service';
import { DfPageNameService } from '../../shared/shell/df-page-name.service';
import { DfMayOpenService } from '../../shared/shell/may-open.service';
import {
  DfApiHealthService,
  HealthCheck,
  OneCheck,
  SetupCheck,
  ServerCheck,
} from '../df-home-health/df-api-health.service';
import { DfHealthPageComponent } from './df-health-page.component';

/* eslint-disable-next-line @typescript-eslint/no-var-requires */
const en = require('../../../assets/i18n/en.json');

const api = (id: number, name: string, kind: string, charged = false) => ({
  id,
  name,
  label: name,
  on: true,
  charged,
  link: `/api-connections/api-types/${kind}/${id}`,
});
const APIS = [
  api(1, 'claims', 'database'),
  api(2, 'rates', 'network'),
  api(3, 'score', 'scripting'),
  api(4, 'warehouse', 'database', true),
];
const at = new Date();
const named = ({ id, label, link, charged }: (typeof APIS)[number]) => ({
  id,
  label,
  link,
  charged,
});

describe('DfHealthPageComponent', () => {
  const check = signal<HealthCheck | null>(null);
  const server = signal<ServerCheck | null>(null);
  const setup = signal<SetupCheck[] | null>(null);
  const alone = signal<Record<number, OneCheck>>({});
  const health = {
    check,
    server,
    setup,
    failingSince: signal({}),
    of: (id: number) =>
      alone()[id] ??
      (check()?.failed.some(one => one.id === id)
        ? { at, error: 'No route to host' }
        : null),
    askNow: jest.fn(() => of(true)),
    useForPasswords: jest.fn(() => of(true)),
    confirmKeySaved: jest.fn(() => of({})),
    refresh: jest.fn(),
    start: jest.fn(),
    again: jest.fn(),
  };
  const paid = { ask: jest.fn(() => of(true)) };
  const dialog = { open: jest.fn() };

  function show(who = 'admin') {
    TestBed.configureTestingModule({
      imports: [
        DfHealthPageComponent,
        TranslocoTestingModule.forRoot({
          langs: { en },
          preloadLangs: true,
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
        }),
      ],
      providers: [
        provideRouter([]),
        { provide: DfApiHealthService, useValue: health },
        { provide: DfPaidReadsService, useValue: paid },
        { provide: DfPageNameService, useValue: { cameFrom: () => null } },
        { provide: DfRulesService, useValue: { apis: signal(APIS) } },
        {
          provide: DfMayOpenService,
          useValue: { who: () => who, mayOpen: () => true },
        },
        {
          provide: DfNewsService,
          useValue: {
            apiLinks: () =>
              of(
                (name: string) =>
                  APIS.find(one => one.name === name)?.link ?? null
              ),
          },
        },
      ],
    }).overrideProvider(MatDialog, { useValue: dialog });
    const fixture = TestBed.createComponent(DfHealthPageComponent);
    fixture.detectChanges();
    const page: HTMLElement = fixture.nativeElement;
    return {
      fixture,
      page,
      text: (id: string) =>
        page
          .querySelector(`[data-testid=${id}]`)
          ?.textContent?.replace(/\s+/g, ' ')
          .trim() ?? '',
      press: (name: string) => {
        const row = Array.from(page.querySelectorAll('li')).find(li =>
          li.textContent?.includes(name)
        );
        row?.querySelector<HTMLElement>('[data-testid=health-one]')?.click();
        fixture.detectChanges();
      },
    };
  }

  beforeEach(() => {
    jest.clearAllMocks();
    alone.set({});
    setup.set(null);
    server.set({
      at,
      parts: [
        { name: 'database', ok: true, code: 'answers' },
        { name: 'cache', ok: true, code: 'answers' },
      ],
    });
    check.set({
      parts: [],
      total: 2,
      back: 2,
      answered: 1,
      failed: [{ ...named(APIS[1]), state: 'failed' }],
      skipped: [APIS[2], APIS[3]].map(one => ({
        ...named(one),
        state: 'skipped' as const,
      })),
      at,
    });
  });

  it('names what has a problem, and says when it was asked', () => {
    const { text } = show();
    expect(text('health-title')).toContain('rates does not answer');
    expect(text('health-at')).toMatch(/^Checked today \d\d:\d\d\.$/);
    expect(text('health-parts')).toMatch(/Database works.*Cache works/);
    expect(text('health-apis')).toMatch(/^rates broken ?No route to host\./);
  });

  it('names a part of the server like an API', () => {
    check.update(was => was && { ...was, failed: [] });
    server.set({
      at,
      parts: [
        {
          name: 'cache',
          ok: false,
          code: 'no_answer',
          consequence: 'Answers are slower.',
        },
      ],
    });
    const { text } = show();
    expect(text('health-title')).toContain(
      'Cache: Does not answer. Answers are slower'
    );
    expect(text('health-parts')).toContain(
      'Does not answer. Answers are slower.'
    );
  });

  it('says why an API was left out, and never that it answers', () => {
    const { text, page } = show();
    expect(text('health-apis')).toMatch(/score not checked ?A call runs/);
    expect(text('health-apis')).toMatch(/warehouse not checked ?Each call/);
    expect(page.textContent).toContain('1 API answers');
  });

  it('asks before a call that can cost money, and stops at a no', () => {
    paid.ask.mockReturnValueOnce(of(false));
    const page = show();
    page.press('warehouse');
    expect(paid.ask).toHaveBeenCalledWith(['warehouse']);
    expect(health.again).not.toHaveBeenCalled();
    page.press('warehouse');
    expect(health.again).toHaveBeenCalledTimes(1);
  });

  it('asks before the code of an API runs', () => {
    dialog.open.mockReturnValueOnce({ afterClosed: () => of(undefined) });
    const page = show();
    page.press('score');
    expect(health.again).not.toHaveBeenCalled();
    dialog.open.mockReturnValueOnce({ afterClosed: () => of(true) });
    page.press('score');
    expect(health.again).toHaveBeenCalledWith(
      expect.objectContaining({ id: 3 }),
      true
    );
    // The answer stands where it was asked for.
    alone.set({ 3: { at, error: '' } });
    page.fixture.detectChanges();
    expect(page.text('health-apis')).toMatch(/score answers ?Answered today/);
  });

  describe('setup of the server', () => {
    const one = (name: string, code: string, more = {}): SetupCheck => ({
      name,
      ok: false,
      code,
      detail: 'In the words of the server.',
      ...more,
    });
    const commands = (list: Array<[string, string]>, more = {}) => ({
      fix: {
        kind: 'commands' as const,
        installation: 'docker' as const,
        commands: list.map(([what, command]) => ({ do: what, command })),
        ...more,
      },
    });
    const key = one(
      'app_key',
      'not_saved',
      commands([['show_key', 'show it']], { confirm: 'app_key_saved' })
    );
    const well = () => check.update(was => was && { ...was, failed: [] });
    const press = ({ page, fixture }: ReturnType<typeof show>, id: string) => {
      page.querySelector<HTMLElement>(`[data-testid=${id}]`)?.click();
      fixture.detectChanges();
    };

    it('is absent where the server does not say', () => {
      expect(show().text('health-setup')).toBe('');
    });

    it('has a line for what is fine, and nothing to open', () => {
      well();
      setup.set([one('address', 'https', { ok: true })]);
      const { text, page } = show();
      expect(text('health-setup')).toMatch(
        /^Address fine ?Reached through https$/
      );
      expect(page.querySelector('[data-testid=setup-open]')).toBeNull();
      expect(text('health-title')).toContain('Everything that was checked');
    });

    it('does not call fine what could not be checked', () => {
      well();
      setup.set([one('packages', 'not_checked', { ok: null })]);
      const { text, page } = show();
      expect(text('health-setup')).toMatch(
        /^Packages not checked ?In the words of the server$/
      );
      expect(page.querySelector('[data-testid=health-setup] .on')).toBeNull();
    });

    it('opens to the commands and asks the server again', () => {
      well();
      setup.set([
        one('packages', 'only_free', {
          ...commands([
            ['copy_licence_files', 'copy a {container}'],
            ['copy_licence_files', 'copy b {container}'],
            ['clear_cache', 'clear {container}'],
          ]),
        }),
      ]);
      const shown = show();
      expect(shown.text('health-title')).toContain('1 thing to do');
      expect(shown.page.querySelector('df-setup-fix')).toBeNull();
      press(shown, 'setup-open');
      expect(shown.page.querySelectorAll('df-setup-fix li')).toHaveLength(2);
      expect(shown.text('server-command')).toBe(
        'copy a {container} copy b {container}'
      );
      // What stands for the name is said once.
      expect(
        shown.page.querySelectorAll('[data-testid=server-command-fill]')
      ).toHaveLength(1);
      health.askNow.mockClear();
      press(shown, 'setup-again');
      expect(health.askNow).toHaveBeenCalledTimes(1);
      expect(shown.text('setup-said')).toMatch(/^Checked today/);
      // Put right: the commands close.
      health.askNow.mockImplementationOnce(() => {
        setup.set([one('packages', 'complete', { ok: true })]);
        return of(true);
      });
      press(shown, 'setup-again');
      expect(shown.page.querySelector('df-setup-fix')).toBeNull();
    });

    it('takes a word for the saved key, and shows no key', () => {
      setup.set([key]);
      const shown = show();
      press(shown, 'setup-open');
      press(shown, 'setup-confirm');
      expect(health.confirmKeySaved).toHaveBeenCalledTimes(1);
    });

    it('says where else a former key belongs', () => {
      setup.set([
        one('app_key', 'changed', {
          params: {
            count: 3,
            readable: 1,
            apis: [{ id: 1, name: 'claims', label: 'Claims' }],
          },
          ...commands([['put_back_key', 'put {former_key}']]),
        }),
      ]);
      const shown = show();
      press(shown, 'setup-open');
      const said = shown.page.querySelector('df-setup-fix')?.textContent;
      expect(said).toContain('about Claims, and 2 more');
      expect(said).toContain('compose file');
      expect(said).toContain('1 other API');
    });

    it('leads to the page where email is set up', () => {
      setup.set([
        one('mail', 'not_set_up', {
          fix: { kind: 'page', page: 'email_service', serviceId: null },
        }),
      ]);
      const { page } = show();
      expect(
        page.querySelector('[data-testid=setup-page]')?.getAttribute('href')
      ).toBe('/api-connections/api-types/utility/create?type=smtp_email');
    });

    it('chooses the email service for forgotten passwords in one press', () => {
      setup.set([
        one('mail', 'not_for_passwords', {
          fix: { kind: 'page', page: 'system_service', serviceId: 12 },
        }),
      ]);
      press(show(), 'setup-mail');
      expect(health.useForPasswords).toHaveBeenCalledWith(12);
    });

    it('tells what does not work from what is only to do', () => {
      well();
      setup.set([key]);
      const { page, fixture } = show();
      const marks = () =>
        Array.from(
          page.querySelectorAll(
            '[data-testid=health-title] .square, [data-testid=health-setup] .square'
          )
        ).map(mark => ['on', 'no', 'un'].find(c => mark.classList.contains(c)));
      expect(marks()).toEqual(['un', 'un']);
      setup.set([one('app_key', 'changed'), key]);
      fixture.detectChanges();
      expect(marks()).toEqual(['no', 'no', 'un']);
    });

    it('sends others to whoever may do it', () => {
      setup.set([{ ...key, fix: null }]);
      expect(show().text('health-setup')).toContain(
        'An administrator without restrictions'
      );
    });
  });

  it('says so where the server does not tell, and calls nothing for others', () => {
    check.set(null);
    server.set({ at, parts: [] });
    const { page, text } = show('limited');
    expect(page.textContent).toContain('does not say how its database');
    expect(text('health-title')).toBe('Nothing was checked yet');
    expect(health.start).not.toHaveBeenCalled();
    expect(health.refresh).not.toHaveBeenCalled();
  });
});
