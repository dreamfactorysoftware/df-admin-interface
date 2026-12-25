import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { MatDialog } from '@angular/material/dialog';
import { Router } from '@angular/router';
import { Translation, TranslocoTestingModule } from '@ngneat/transloco';
import { BehaviorSubject, NEVER, of } from 'rxjs';
import { DfAuthService } from 'src/app/adf-user-management/services/df-auth.service';
import { DfGiveAccessDialog } from '../../access/df-give-access.component';
import { AppUpdateService } from '../../services/app-update.service';
import { DfPresentationService } from '../../services/df-presentation.service';
import { DfSnackbarService } from '../../services/df-snackbar.service';
import { DfThemeService } from '../../services/df-theme.service';
import { DfUserDataService } from '../../services/df-user-data.service';
import { DfSetupService } from '../../setup/df-setup.service';
import { ROUTES } from '../../types/routes';
import { DfNavService } from '../df-side-nav/df-nav.service';
import { PaletteActionsService } from './palette-actions.service';
import { PaletteRecordsService } from './palette-records.service';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const ROOT: Translation = require('../../../../assets/i18n/en.json');
const KEYS = '/api-connections/api-keys';
const ROLES = '/api-connections/role-based-access';
const EXPLORER = '/api-connections/data-explorer';
const MASKING = '/api-security/data-masking';

describe('what the search offers', () => {
  let http: HttpTestingController;
  let actions: PaletteActionsService;
  let records: PaletteRecordsService;
  const userData$ = new BehaviorSubject({ id: 1 });
  const state = signal<unknown>(null);
  const nav = signal(new Set<string>());
  const openSnackBar = jest.fn();
  const open = jest.fn(() => NEVER);

  const ids = () => actions.actions().map(entry => entry.id);
  const answer = (end: string, resource: unknown[]) =>
    http.expectOne(r => r.url.endsWith(end)).flush({ resource });

  beforeEach(() => {
    jest.clearAllMocks();
    state.set({
      items: [],
      rows: [
        {
          id: 3,
          name: 'claims',
          label: 'Health claims',
          type: 'mysql',
          link: '/api-connections/api-types/database/3',
        },
      ],
    });
    nav.set(new Set([KEYS, ROLES, EXPLORER, MASKING]));
    TestBed.configureTestingModule({
      imports: [
        HttpClientTestingModule,
        TranslocoTestingModule.forRoot({
          langs: { en: ROOT },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        { provide: Router, useValue: { url: '/home' } },
        { provide: DfUserDataService, useValue: { userData$ } },
        { provide: DfSetupService, useValue: { state } },
        {
          provide: DfNavService,
          useValue: {
            nav: signal([
              {
                path: '/admin-settings',
                route: ROUTES.ADMIN_SETTINGS,
                subRoutes: [{ path: KEYS, route: ROUTES.API_KEYS }],
              },
            ]),
            pages: () => [...nav()].map(path => ({ path })),
          },
        },
        {
          provide: MatDialog,
          useValue: { open: () => ({ afterClosed: () => of(true) }) },
        },
        { provide: DfGiveAccessDialog, useValue: { open } },
        { provide: DfSnackbarService, useValue: { openSnackBar } },
        ...[
          AppUpdateService,
          DfPresentationService,
          DfThemeService,
          DfAuthService,
        ].map(provide => ({ provide, useValue: {} })),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    actions = TestBed.inject(PaletteActionsService);
    records = TestBed.inject(PaletteRecordsService);
  });

  const key = { name: 'Portal', isActive: true, roleId: 2 };

  it('names pages as the sidebar does, with their section', () => {
    expect(actions.pages().map(p => [p.label, p.type, p.path])).toEqual([
      ['Access', undefined, '/admin-settings'],
      ['Keys', 'Access', KEYS],
    ]);
  });

  it('gives access to the only API without asking which', () => {
    const give = actions.actions().find(a => a.id === 'action.giveAccess');
    give?.run?.();
    expect(open).toHaveBeenCalledWith(
      expect.objectContaining({ serviceId: 3, serviceName: 'claims' })
    );
  });

  it('offers nothing about pages this person does not have', () => {
    nav.set(new Set([EXPLORER]));
    records.keys.set([{ id: 5, ...key }]);
    expect(ids().filter(id => !id.startsWith('setting.'))).toEqual([]);
    records.refresh();
    http.expectOne(r => r.url.endsWith('/system/service'));
    http.verify();
  });

  it('stops a key and says so only when the server confirms it', () => {
    records.keys.set([{ id: 5, ...key }]);
    const stop = () =>
      actions
        .actions()
        .find(a => a.id === 'action.key.5')
        ?.run?.();
    const patch = () => http.expectOne(r => r.method === 'PATCH');

    stop();
    const refused = patch();
    expect(refused.request.body).toEqual({ isActive: false });
    refused.flush({ id: 5, isActive: true });
    expect(openSnackBar).not.toHaveBeenCalled();

    stop();
    patch().flush({ id: 5, isActive: false });
    expect(openSnackBar).toHaveBeenCalledWith(
      'commandPalette.stop.done',
      'success'
    );
  });

  it('leaves the keys of the installation alone', () => {
    records.keys.set([{ id: 1, name: 'admin', isActive: true, roleId: null }]);
    expect(ids()).not.toContain('action.key.1');
  });

  it('knows tables from the scan, else from the database', () => {
    state.update(s => ({
      ...(s as object),
      rows: ['claims', 'lending'].map((name, id) => ({
        id,
        name,
        label: name,
        link: `/api-connections/api-types/database/${id}`,
      })),
    }));
    records.readTables();
    answer('/data_masking/table', [
      {
        service: 'claims',
        tables: [{ name: 'members', strip: [{ column: 'ssn' }] }],
      },
    ]);
    answer('/lending/_schema', ['loan']);
    expect(records.entries().map(e => [e.label, e.type, e.query])).toEqual([
      ['members', 'Table in claims', { service: 'claims', table: 'members' }],
      [
        'ssn',
        'Column of members in claims',
        { service: 'claims', table: 'members' },
      ],
      ['loan', 'Table in lending', { service: 'lending', table: 'loan' }],
    ]);
    records.readTables();
    http.verify();
  });

  it('forgets the records when somebody else signs in', () => {
    records.keys.set([{ id: 5, ...key }]);
    userData$.next({ id: 2 });
    expect(records.keys()).toEqual([]);
    userData$.next({ id: 1 });
  });
});
