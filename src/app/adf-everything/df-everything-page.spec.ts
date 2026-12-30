import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialogModule } from '@angular/material/dialog';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoTestingModule, Translation } from '@ngneat/transloco';
import { BehaviorSubject, of } from 'rxjs';
import { navSections } from '../shared/shell/everything-map';
import { DfUserDataService } from '../shared/services/df-user-data.service';
import { DfSystemConfigDataService } from '../shared/services/df-system-config-data.service';
import { Clipboard } from '@angular/cdk/clipboard';
import { signal } from '@angular/core';
import { DfApiHealthService } from '../adf-home/df-home-health/df-api-health.service';
import { DfRulesService } from '../shared/rules/df-rules.service';
import { DfSetupService } from '../shared/setup/df-setup.service';
import { DfSetupTextService } from '../shared/setup/setup-text.service';
import { UserSession } from '../shared/types/user';
import { transformRoutes } from '../shared/utilities/route';
import { routes } from '../routes';
import { DfEverythingPageComponent } from './df-everything-page.component';

/* eslint-disable @typescript-eslint/no-var-requires */
const EN: Translation = require('../../assets/i18n/en.json');
const PAGE: Record<
  string,
  Record<string, string>
> = require('../../assets/i18n/everything/en.json');
/* eslint-enable @typescript-eslint/no-var-requires */

describe('DfEverythingPageComponent', () => {
  let latest: ComponentFixture<DfEverythingPageComponent>;

  const state = signal<object | null>(null);
  const book = signal<object | null>(null);
  beforeEach(() => {
    state.set(null);
    book.set(null);
  });

  function show(user: Partial<UserSession>, rules = {}, find = '') {
    const environment = { platform: { rules, license: 'GOLD' } };
    TestBed.configureTestingModule({
      imports: [
        DfEverythingPageComponent,
        HttpClientTestingModule,
        MatDialogModule,
        RouterTestingModule,
        TranslocoTestingModule.forRoot({
          langs: { en: { ...EN, everything: PAGE } as Translation },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        {
          provide: DfSetupService,
          useValue: { state, countIn: () => undefined, builtInOf: () => 0 },
        },
        { provide: DfRulesService, useValue: { book, load: jest.fn() } },
        {
          provide: DfSetupTextService,
          useValue: { forAgent: () => '# DreamFactory setup' },
        },
        {
          provide: ActivatedRoute,
          useValue: {
            data: of({}),
            queryParamMap: of(convertToParamMap(find ? { find } : {})),
          },
        },
        {
          provide: DfSystemConfigDataService,
          useValue: {
            environment,
            environment$: new BehaviorSubject(environment),
          },
        },
      ],
    });
    TestBed.inject(DfUserDataService).userData = {
      id: 7,
      name: 'Pat',
      sessionToken: 'token',
      ...user,
    } as UserSession;
    const fixture = TestBed.createComponent(DfEverythingPageComponent);
    latest = fixture;
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }
  const admin = { isSysAdmin: true, isRootAdmin: true };
  const links = (page: HTMLElement) =>
    Array.from(page.querySelectorAll('a')).map(a => a.getAttribute('href'));

  it('has plain words for every page there is, beside its usual name', () => {
    const groups = navSections(transformRoutes(routes)).slice(2);
    const last = groups
      .flatMap(({ subRoutes }) => subRoutes ?? [])
      .map(({ path }) => path.split('/').pop() ?? '');
    expect(last.length).toBeGreaterThan(25);
    expect(last.filter(name => !PAGE['words'][name])).toEqual([]);
  });

  it('lists each page once', () => {
    const all = links(show(admin));
    expect(all.length).toBeGreaterThan(20);
    expect(new Set(all).size).toBe(all.length);
  });

  it('counts the columns to check as every other page does', () => {
    const ref = { service: 'shop', table: 'people', column: 'note' };
    book.set({
      apis: [{ name: 'shop' }],
      about: () => ({ deciders: [], waiting: 4 }),
      toCheck: () => ({ now: [ref], later: [ref, ref, ref] }),
    });
    expect(show(admin).textContent).toContain('1 to check');
  });

  it('asks who decides only where the server keeps contacts', () => {
    expect(links(show(admin))).not.toContain('/api-security/deciders');
    TestBed.resetTestingModule();
    expect(links(show(admin, { contacts: true }))).toContain(
      '/api-security/deciders'
    );
  });

  it('draws large what somebody looked for, by either name', () => {
    const hits = (find: string) => {
      TestBed.resetTestingModule();
      return Array.from(show(admin, {}, find).querySelectorAll('.hit a')).map(
        a => a.getAttribute('href')
      );
    };
    expect(hits('web pages')).toEqual(['/system-settings/config/cors']);
    expect(hits('CORS')).toEqual(['/system-settings/config/cors']);
  });

  it('names it as the headline, with the way there', () => {
    const at = (find: string) => {
      TestBed.resetTestingModule();
      const page = show(admin, {}, find);
      const part = (id: string) =>
        page.querySelector(`[data-testid=everything-${id}]`);
      return [
        part('title')?.textContent?.trim(),
        part('open')?.getAttribute('href') ?? null,
      ];
    };
    expect(at('cors')).toEqual([
      'Web pages that may call, called CORS.',
      '/system-settings/config/cors',
    ]);
    expect(at('zebra')).toEqual(['Nothing here is called zebra.', null]);
    expect(at('')[1]).toBeNull();
  });

  it('says how many there are once it knows, and nothing before', () => {
    const page = show(admin);
    const said = () =>
      page.querySelector('[data-testid=nav-system-settings-config-cors] .fact')
        ?.textContent;
    expect(said()).toBeUndefined();
    TestBed.inject(HttpTestingController)
      .match(({ url }) => url.endsWith('/system/cors'))
      .forEach(call => call.flush({ resource: [], meta: { count: 0 } }));
    latest.detectChanges();
    expect(said()?.trim()).toBe('none');
  });

  it('says of the server what Rules and its own page say, the worst first', () => {
    const page = show(admin);
    const said = () => {
      latest.detectChanges();
      return page
        .querySelector('[data-testid=nav-system-settings-health] .fact')
        ?.textContent?.trim();
    };
    const health = TestBed.inject(DfApiHealthService);
    const check = {
      parts: [],
      total: 2,
      back: 2,
      answered: 1,
      failed: [{ id: 1, label: 'Rates', link: '', state: 'failed' as const }],
      skipped: [],
      at: new Date(),
    };
    health.server.set({
      at: new Date(),
      parts: [{ name: 'cache', ok: false, code: 'no_answer' }],
    });
    expect(said()).toBe('Cache: Does not answer');
    health.check.set(check);
    expect(said()).toBe('Rates does not answer');
    // On its way nothing is claimed.
    health.check.set({ ...check, at: null });
    expect(said()).toBeUndefined();
    health.server.set({ at: new Date(), parts: [] });
    health.check.set({ ...check, failed: [], answered: 2 });
    expect(said()).toBe('works');
  });

  it('asks for no number of a page this person may not open', () => {
    show({ isSysAdmin: false, roleId: 3 });
    const { length } = TestBed.inject(HttpTestingController).match(({ url }) =>
      /system\/(admin|cors|lookup)$/.test(url)
    );
    expect(length).toBe(0);
  });

  it('gives people without admin rights their pages only', () => {
    const all = links(show({ isSysAdmin: false, roleId: 3 }));
    expect(all).toContain('/api-connections/api-docs');
    expect(all).not.toContain('/home');
    expect(all).not.toContain('/admin-settings/admins');
  });

  it('copies what is set up as text for an agent, once it is known', () => {
    const page = show(admin);
    const entry = () =>
      page.querySelector<HTMLElement>('[data-testid=everything-setup]');
    expect(entry()).toBeNull();
    state.set({ rows: [] });
    latest.detectChanges();
    const row = entry()?.closest('li');
    expect(row?.querySelector('.word')?.textContent).toBe(
      'What is set up, as text for an AI agent'
    );
    expect(row?.closest('section')?.getAttribute('aria-labelledby')).toBe(
      'group-server'
    );
    // The text has the address that others use.
    TestBed.inject(HttpTestingController).expectOne(({ url }) =>
      url.endsWith('/system/custom')
    );
    const copy = jest
      .spyOn(TestBed.inject(Clipboard), 'copy')
      .mockReturnValue(true);
    entry()?.click();
    latest.detectChanges();
    expect(copy).toHaveBeenCalledWith('# DreamFactory setup');
    expect(entry()?.textContent?.trim()).toBe('Copied');
  });

  it('gives everybody the way to the own password and out', () => {
    const page = show({ isSysAdmin: false, roleId: 3 });
    expect(links(page)).toContain('/profile');
    expect(
      page.querySelector('[data-testid=everything-logout]')
    ).not.toBeNull();
  });
});
