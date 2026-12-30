import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { Router } from '@angular/router';
import { Translation, TranslocoTestingModule } from '@ngneat/transloco';
import { BehaviorSubject, NEVER } from 'rxjs';
import { DfAuthService } from 'src/app/adf-user-management/services/df-auth.service';
import { DfGiveAccessDialog } from '../../access/df-give-access-dialog';
import { AppUpdateService } from '../../services/app-update.service';
import { DfPresentationService } from '../../services/df-presentation.service';
import { DfThemeService } from '../../services/df-theme.service';
import { DfUserDataService } from '../../services/df-user-data.service';
import { DfSetupService } from '../../setup/df-setup.service';
import { ROUTES } from '../../types/routes';
import { DfMayOpenService } from '../may-open.service';
import { PaletteActionsService } from './palette-actions.service';
import { narrow, search } from './palette-index';
import { CORS, PaletteRecordsService } from './palette-records.service';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const ROOT: Translation = require('../../../../assets/i18n/en.json');
const KEYS = '/api-connections/api-keys';
const ROLES = '/api-connections/role-based-access';
const ACTIVITY = '/activity';
const EXPLORER = '/api-connections/data-explorer';
const MASKING = '/api-security/data-masking';

@Component({ standalone: true, template: '' })
class EmptyPageComponent {}

describe('what the search offers', () => {
  let http: HttpTestingController;
  let actions: PaletteActionsService;
  let records: PaletteRecordsService;
  const userData$ = new BehaviorSubject({ id: 1 });
  const state = signal<unknown>(null);
  const nav = signal(new Set<string>());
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
        { provide: DfSetupService, useValue: { state, failure: signal(null) } },
        {
          provide: DfMayOpenService,
          useValue: {
            mayOpen: (path: string) => nav().has(path),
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
        { provide: DfGiveAccessDialog, useValue: { open } },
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

  it('names pages as Everything does, with their group', () => {
    expect(actions.pages().map(p => [p.label, p.type, p.path])).toEqual([
      ['Who may call', undefined, '/admin-settings'],
      ['Keys', 'Who may call', KEYS],
    ]);
  });

  it('has a text for everything it offers', () => {
    // Every page there is, so that nothing is left out here.
    const paths = (o: object, at = ''): string[] =>
      Object.entries(o).flatMap(([key, value]) =>
        value && typeof value === 'object'
          ? [`${at}/${key}`, ...paths(value, `${at}/${key}`)]
          : []
      );
    nav.set(new Set(paths(ROOT['nav'])));
    records.keys.set([{ ...key, id: 4 }]);
    const labels = [
      ...actions.actions(),
      ...actions.pages(),
      ...actions.forAddress('https://portal.example.org'),
    ].map(({ label }) => label);
    expect(labels).toContain('Create key');
    expect(labels).toContain('Create scheduled task');
    expect(labels.length).toBeGreaterThan(20);
    expect(
      labels.filter(label => /^$|^[\w-]+(\.[\w-]+)+$/.test(label))
    ).toEqual([]);
  });

  it('offers a page to allow, not the description of an API', () => {
    nav.set(new Set([CORS]));
    expect(actions.forAddress('https://portal.example.org')).toHaveLength(1);
    expect(actions.forAddress('https://a.example.org/openapi.json')).toEqual(
      []
    );
    expect(actions.forAddress('https://a.example.org/rates?wsdl')).toEqual([]);
  });

  it('gives access to the only API without asking which', () => {
    const give = actions.actions().find(a => a.id === 'action.giveAccess');
    give?.run?.();
    expect(open).toHaveBeenCalledWith(
      expect.objectContaining({ serviceId: 3, serviceName: 'claims' })
    );
  });

  it('deletes an API on its page', () => {
    nav.set(new Set(['/api-connections/api-types/database']));
    expect(
      actions.actions().find(({ id }) => id === 'action.delete.api.3')
    ).toMatchObject({
      path: '/api-connections/api-types/database/3',
      query: { delete: 1 },
    });
  });

  it('finds a request number and an address in the log', () => {
    const number = '24a6b7a8-9ad7-46a1-861e-81d4c2b6df20';
    expect(actions.forCalls(number)).toEqual([]);
    nav.set(new Set([ACTIVITY]));
    const found = (text: string) => actions.forCalls(text)[0]?.query;
    expect(found(` ${number} `)).toEqual({ number });
    expect(found('192.0.2.7')).toEqual({ address: '192.0.2.7' });
    expect(found('2001:db8::1')).toEqual({ address: '2001:db8::1' });
    for (const text of ['10.5', 'claims', '14:29:45', 'add', '2026-12-27']) {
      expect(found(text)).toBeUndefined();
    }
  });

  it('lists the keys that work with Stop, the one used last first', () => {
    records.keys.set([
      { ...key, id: 4 },
      { ...key, id: 5, name: 'Batch' },
      { ...key, id: 6, name: 'Off', isActive: false },
      { ...key, id: 1, name: 'admin', roleId: null },
    ]);
    records.keysUsed.set(new Map([[4, new Date()]]));
    const all = actions.keysToStop();
    expect(all.map(({ label }) => label)).toEqual(['Portal', 'Batch']);
    expect(all[0].beside).toMatchObject({
      label: 'Stop Portal',
      short: 'Stop',
      path: `${KEYS}/4`,
      query: { stop: 1 },
    });
    expect(narrow(all, 'bat').map(({ label }) => label)).toEqual(['Batch']);
  });

  it('says when a key was last called, and leaves tests out', () => {
    const calls = { ok: 1, refused: 0, limited: 0, failed: 0 };
    records.keys.set([
      { ...key, id: 4, createdDate: '2026-12-20 10:00:00' },
      { ...key, id: 5, name: 'Tested', createdDate: '2026-12-20 10:00:00' },
      { ...key, id: 6, name: 'New', createdDate: '2026-12-22 10:00:00' },
      { ...key, id: 7, name: 'Early', createdDate: '2026-11-01 10:00:00' },
    ]);
    records.readKeysUsed();
    http
      .expectOne(r => r.url.endsWith('/access_usage'))
      .flush({
        resource: [
          { subjectId: 4, lastUsedAt: '2026-12-22 12:00:00' },
          { subjectId: 5, lastUsedAt: '2026-12-22 12:00:00' },
          { subjectId: 7, lastUsedAt: '2026-11-02 12:00:00' },
        ],
      });
    http
      .expectOne(r => r.url.endsWith('/request_log'))
      .flush({
        resource: [
          { ...calls, appId: 4, lastAt: '2026-12-21 12:00:00' },
          { ...calls, ok: 0, tests: 3, appId: 5, lastAt: null },
          { ...calls, appId: 6, lastAt: '2026-12-21 12:00:00' },
        ],
        meta: { since: '2026-12-10 00:00:00' },
      });
    const known = [...records.keysUsed()].map(([id, at]) => [
      id,
      at.getUTCDate(),
    ]);
    expect(new Map(known as [number, number][])).toEqual(
      new Map([
        [4, 21],
        [6, 21],
        [7, 2],
      ])
    );
    const texts = Object.fromEntries(
      actions.keysToStop().map(({ label, type }) => [label, !!type])
    );
    expect(texts).toMatchObject({ Tested: false, New: false, Early: true });
  });

  it('allows the address that was typed', () => {
    expect(actions.forAddress('https://app.example.com')).toEqual([]);
    nav.set(new Set([CORS]));
    expect(actions.forAddress('orders')).toEqual([]);
    expect(actions.forAddress('https://app.example.com/orders')).toEqual([
      expect.objectContaining({
        path: `${CORS}/create`,
        query: { origin: 'https://app.example.com' },
      }),
    ]);
    records.cors.set([
      { id: 1, path: 'api/*', origin: 'https://app.example.com' },
    ]);
    expect(actions.forAddress('https://app.example.com')).toEqual([]);
  });

  it('offers nothing about pages this person does not have', () => {
    nav.set(new Set([EXPLORER]));
    records.keys.set([{ id: 5, ...key }]);
    expect(ids().filter(id => !id.startsWith('setting.'))).toEqual([]);
    records.refresh();
    http.expectOne(r => r.url.endsWith('/system/service'));
    http.verify();
  });

  it('offers the comparison where there is a database', () => {
    const found = () => search(actions.actions(), 'compare callers')[0];
    expect(found()?.id).not.toBe('action.compare');
    nav.set(new Set([KEYS, '/api-connections/api-types/database']));
    expect(found()).toMatchObject({ id: 'action.compare', kind: 'action' });
    state.set({
      items: [],
      rows: [
        {
          id: 4,
          name: 'rates',
          label: 'Rates',
          type: 'rws',
          link: '/api-connections/api-types/network/4',
        },
      ],
    });
    expect(ids()).not.toContain('action.compare');
  });

  it('stops and starts a key on its page', () => {
    records.keys.set([
      { id: 5, ...key },
      { id: 6, ...key, name: 'Old portal', isActive: false },
    ]);
    const found = (text: string) => search(actions.actions(), text)[0];
    expect(found('stop portal')).toMatchObject({
      path: `${KEYS}/5`,
      query: { stop: 1 },
    });
    expect(found('start old portal')).toMatchObject({
      path: `${KEYS}/6`,
      query: { start: 1 },
    });
  });

  it('starts to replace a key on its page, and offers a copy', () => {
    records.keys.set([{ id: 5, ...key }]);
    const found = search(actions.actions(), 'replace the key of portal');
    expect(found[0]).toMatchObject({
      path: `${KEYS}/5`,
      query: { replace: 1 },
    });
    expect(search(actions.actions(), 'duplicate')[0].label).toBe(
      'Duplicate Portal'
    );
  });

  it('opens the page of a key to delete it', () => {
    records.keys.set([{ id: 5, ...key }]);
    expect(search(actions.actions(), 'delete portal')[0]).toMatchObject({
      label: 'Delete Portal',
      path: `${KEYS}/5`,
      query: { delete: 1 },
    });
  });

  it.each(['changes', 'history', 'audit', 'who changed', 'audit log'])(
    'finds the changes by "%s"',
    text => {
      nav.set(new Set(['/activity']));
      expect(search(actions.pages(), text)[0]).toMatchObject({
        path: '/activity',
        query: { view: 'changes' },
      });
    }
  );

  it.each(['openapi', 'postman'])('offers the file of an API by "%s"', text => {
    nav.set(new Set(['/api-connections/api-docs']));
    expect(search(actions.actions(), text)[0]).toMatchObject({
      label: 'Download the OpenAPI file of Health claims, all tables',
      path: '/api-connections/api-docs/claims',
      query: { download: 1 },
    });
  });

  it('offers the file of what one key can call', () => {
    nav.set(
      new Set(['/api-connections/api-docs', '/api-connections/api-keys'])
    );
    records.keys.set([
      { id: 7, name: 'Portal', isActive: true, roleId: 2 },
      { id: 8, name: 'Without role', isActive: true, roleId: null },
    ]);
    const ofKeys = search(actions.actions(), 'openapi').filter(({ id }) =>
      id.startsWith('action.download.key.')
    );
    expect(ofKeys).toHaveLength(1);
    // Saves it at once and leads to no page.
    expect(ofKeys[0]).toMatchObject({
      id: 'action.download.key.7',
      label: 'Download the OpenAPI file for Portal',
      run: expect.any(Function),
    });
    expect(ofKeys[0].path).toBeUndefined();
  });

  it('finds what to do with a leaked key', () => {
    nav.set(new Set(['/api-connections/api-keys']));
    records.keys.set([{ id: 7, name: 'Portal', isActive: true, roleId: 2 }]);
    expect(search(actions.actions(), 'leaked')[0]).toMatchObject({
      path: '/api-connections/api-keys/7',
      query: { replace: 1 },
    });
  });

  it('checks the server and its APIs for whoever may', () => {
    expect(ids()).not.toContain('action.health');
    nav.set(new Set(['/system-settings/health']));
    for (const words of ['status', 'disk space']) {
      expect(search(actions.actions(), words)[0]).toMatchObject({
        path: '/system-settings/health',
        query: { check: '1' },
      });
    }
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

  it('reads the tables as soon as it knows the databases', () => {
    const known = state();
    state.set(null);
    records.readTables();
    expect(records.readingTables()).toBe(true);
    http.expectNone(r => r.url.endsWith('/data_masking/table'));
    state.set(known);
    // Effects run with the page.
    TestBed.createComponent(EmptyPageComponent).detectChanges();
    answer('/data_masking/table', [
      { service: 'claims', tables: [{ name: 'members' }] },
    ]);
    expect(records.tableNames().map(({ table }) => table)).toEqual(['members']);
    expect(records.readingTables()).toBe(false);
  });

  it('does not ask a database that costs money for its tables', () => {
    state.update(s => ({
      ...(s as object),
      rows: [
        {
          id: 1,
          name: 'sales',
          label: 'sales',
          type: 'snowflake',
          link: '/api-connections/api-types/database/1',
        },
      ],
    }));
    records.readTables();
    expect(records.readingTables()).toBe(true);
    answer('/data_masking/table', []);
    http.expectNone(r => r.url.endsWith('/sales/_schema'));
    expect(records.readingTables()).toBe(false);
  });

  it('forgets the records when somebody else signs in', () => {
    records.keys.set([{ id: 5, ...key }]);
    userData$.next({ id: 2 });
    expect(records.keys()).toEqual([]);
    userData$.next({ id: 1 });
  });
});
