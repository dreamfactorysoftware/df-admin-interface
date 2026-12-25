import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { HttpErrorResponse } from '@angular/common/http';
import { AppError, normalizeError } from 'src/app/shared/utilities/app-error';
import { DfSetupService } from 'src/app/shared/setup/df-setup.service';
import { deriveSetup } from 'src/app/shared/setup/setup.logic';
import { DfDashboardComponent } from './df-dashboard.component';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const en = require('src/assets/i18n/en.json');

const NOTHING = {
  services: [],
  groups: { pgsql: 'Database' },
  roles: [],
  apps: [],
  usage: [],
  limits: [],
  masking: null,
  baselines: null,
  mcp: [],
  admins: 1,
  catalog: null,
  channels: null,
  scripts: 0,
  tasks: 0,
  aauth: null,
  locked: [],
};
const ONE_API = {
  ...NOTHING,
  services: [
    { id: 11, name: 'claims', label: 'Claims', type: 'pgsql', createdById: 1 },
  ],
};

describe('DfDashboardComponent', () => {
  const state = signal(deriveSetup(NOTHING, new Set()));
  const failure = signal<AppError | null>(null);
  const setup = {
    state,
    failure,
    load: jest.fn(),
    hidden: signal(false),
    setDismissed: jest.fn(),
    revisit: jest.fn(),
  };

  function render(isSysAdmin = true): HTMLElement {
    TestBed.configureTestingModule({
      imports: [
        DfDashboardComponent,
        NoopAnimationsModule,
        RouterTestingModule,
        TranslocoTestingModule.forRoot({
          langs: { en },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
        }),
      ],
      providers: [
        { provide: DfSetupService, useValue: setup },
        { provide: DfUserDataService, useValue: { userData: { isSysAdmin } } },
      ],
    });
    const fixture = TestBed.createComponent(DfDashboardComponent);
    fixture.autoDetectChanges();
    return fixture.nativeElement;
  }
  afterEach(() => failure.set(null));
  const text = (root: HTMLElement, selector: string) =>
    root.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim();

  it('asks an empty instance what to connect', () => {
    state.set(deriveSetup(NOTHING, new Set()));
    const page = render();
    expect(text(page, 'h1')).toBe('What should your first API serve?');
    expect(page.querySelectorAll('[data-testid^=home-create-]')).toHaveLength(
      4
    );
    expect(page.querySelector('[data-testid=home-next]')).toBeNull();
  });

  it('names the next open step, and moves on with Later', () => {
    state.set(deriveSetup(ONE_API, new Set()));
    const page = render();
    expect(text(page, 'h1')).toBe('Claims has not been called yet');
    const next = page.querySelector('[data-testid=home-next]');
    expect(next?.getAttribute('href')).toBe('/api-connections/api-docs/claims');
    page.querySelector<HTMLButtonElement>('.next-actions button')?.click();
    expect(text(page, 'h1')).toBe('No role can reach Claims');
  });

  it('shows each port with its state in words', () => {
    state.set(deriveSetup(ONE_API, new Set()));
    const port = render().querySelector('[data-testid=port-limit-claims]');
    expect(port?.getAttribute('data-state')).toBe('open');
    expect(port?.getAttribute('aria-label')).toBe('Claims, rate limit: to do');
  });

  const failed = (status: number) =>
    failure.set(
      normalizeError(
        new HttpErrorResponse({ status, error: { error: { message: 'boom' } } })
      )
    );

  it('says that it could not load, with Retry, and claims nothing', () => {
    failed(500);
    const page = render();
    expect(text(page, '[data-testid=home-failed]')).toContain(
      'The server hit an error.'
    );
    expect(page.querySelector('df-patch-panel')).toBeNull();
    expect(page.querySelector('[data-testid^=home-create-]')).toBeNull();
    page
      .querySelector<HTMLButtonElement>('[data-testid=home-failed] button')
      ?.click();
    expect(setup.load).toHaveBeenCalled();
  });

  it('tells an admin without access so, in place of "all done"', () => {
    failed(403);
    const page = render();
    expect(text(page, 'h1')).toBe('Home');
    expect(text(page, '[data-testid=home-no-access]')).toBe(
      'You do not have access to the setup overview.'
    );
    expect(page.querySelector('df-platform-ports')).toBeNull();
  });

  it('gives people without admin rights their pages only', () => {
    const page = render(false);
    expect(text(page, 'h1')).toBe('Home');
    expect(page.querySelector('df-patch-panel')).toBeNull();
    expect(
      page.querySelector('a[href="/api-connections/api-docs"]')
    ).not.toBeNull();
  });
});
