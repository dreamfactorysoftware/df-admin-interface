import { isBuiltIn } from '../../utilities/built-in-key';
import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { Router } from '@angular/router';
import { TranslocoService } from '@ngneat/transloco';
import { filter, switchMap } from 'rxjs';
import { DfAuthService } from 'src/app/adf-user-management/services/df-auth.service';
import { DfGiveAccessDialog } from '../../access/df-give-access.component';
import { URLS } from '../../constants/urls';
import { AppUpdateService } from '../../services/app-update.service';
import { DfPresentationService } from '../../services/df-presentation.service';
import { DfSnackbarService } from '../../services/df-snackbar.service';
import { DfThemeService, ThemeMode } from '../../services/df-theme.service';
import { ApiRow } from '../../setup/setup.types';
import { Nav } from '../../types/nav';
import { ROUTES } from '../../types/routes';
import { DfConfirmDialogComponent } from '../df-confirm-dialog/df-confirm-dialog.component';
import { DfNavService } from '../df-side-nav/df-nav.service';
import { PaletteEntry } from './palette-index';
import { KeyRecord, PaletteRecordsService } from './palette-records.service';
import { PAGE_NAMES, PAGE_WORDS } from './palette-words';

const APIS = `/${ROUTES.API_CONNECTIONS}`;
const DATABASE = `${APIS}/${ROUTES.API_TYPES}/${ROUTES.DATABASE}`;
const KEYS = `${APIS}/${ROUTES.API_KEYS}`;
const ROLES = `${APIS}/${ROUTES.ROLE_BASED_ACCESS}`;
const SCRIPTS = `${APIS}/${ROUTES.EVENT_SCRIPTS}`;
const LIMITS = `/${ROUTES.API_SECURITY}/${ROUTES.RATE_LIMITING}`;
const USERS = `/${ROUTES.ADMIN_SETTINGS}/${ROUTES.USERS}`;
const MCP = `/${ROUTES.AI}/${ROUTES.AI_MCP}`;
const ACTIVITY = `/${ROUTES.ACTIVITY}`;

/** Forms the search opens directly: page, its text, other words. */
const CREATE: Array<[page: string, label: string, words: string]> = [
  [
    DATABASE,
    'setup.createApi',
    'new api, add api, add service, new service, connect database, new connection, data source, generate api, sample, demo',
  ],
  [
    KEYS,
    'setup.action.key',
    'new key, new app, add app, new token, new client, duplicate key, copy key',
  ],
  [ROLES, 'setup.action.role', 'new role, new policy, new permission'],
  [
    LIMITS,
    'setup.action.limit',
    'new limit, throttle, throttling, quota, 429, usage plan',
  ],
  [
    SCRIPTS,
    'setup.action.script',
    'new script, new webhook, new trigger, hook',
  ],
  [
    USERS,
    'nav.admin-settings.users.create.nav',
    'new user, invite, add person',
  ],
];

/** The pages and the things to do that the search offers this person. */
@Injectable({ providedIn: 'root' })
export class PaletteActionsService {
  private http = inject(HttpClient);
  private router = inject(Router);
  private dialog = inject(MatDialog);
  private giveAccess = inject(DfGiveAccessDialog);
  private transloco = inject(TranslocoService);
  private records = inject(PaletteRecordsService);
  private nav = inject(DfNavService);
  private snackbar = inject(DfSnackbarService);
  private theme = inject(DfThemeService);
  private presentation = inject(DfPresentationService);
  private update = inject(AppUpdateService);
  private auth = inject(DfAuthService);
  /** Changes when the texts do. */
  private texts = toSignal(this.transloco.selectTranslation());

  /** The sidebar, named as it names them. */
  readonly pages = computed<PaletteEntry[]>(() => {
    this.texts();
    return this.pagesOf(this.nav.nav());
  });

  private pagesOf(nav: readonly Nav[], section?: string): PaletteEntry[] {
    return nav.flatMap(({ path, linkPath, subRoutes }) => {
      const last = path.split('/').pop() ?? '';
      const label = this.t(`nav${path.replace(/\//g, '.')}.nav`);
      return [
        {
          id: `page.${path}`,
          kind: 'page' as const,
          label,
          type: section,
          path: linkPath ?? path,
          names: PAGE_NAMES[last],
          words: PAGE_WORDS[last],
        },
        ...this.pagesOf(subRoutes ?? [], label),
      ];
    });
  }

  readonly actions = computed<PaletteEntry[]>(() => {
    this.texts();
    return [
      ...this.accessActions(),
      ...this.connectActions(),
      ...CREATE.filter(([page]) => this.records.offers(page)).map(
        ([page, label, words]) => ({
          id: `create.${page}`,
          kind: 'action' as const,
          label: this.t(label),
          words,
          path: `${page}/${ROUTES.CREATE}`,
        })
      ),
      ...(this.records.offers(ACTIVITY)
        ? [
            {
              id: 'action.refused',
              kind: 'action' as const,
              label: this.t('commandPalette.commands.refused'),
              names: ['Denied', 'Refused', '401', '403', 'Unauthorized'],
              words:
                'forbidden, permission denied, access denied, not authenticated, blocked, failed',
              path: ACTIVITY,
              query: { show: 'refused' },
            },
          ]
        : []),
      ...(this.records.offers(KEYS)
        ? this.records.keys().filter(key => !isBuiltIn(key))
        : []
      ).flatMap(key => [this.stopOrStart(key), this.replaceKey(key)]),
      ...this.settings(),
    ];
  });

  /** What helps next when nothing is typed. */
  readonly suggested = computed<PaletteEntry[]>(() => {
    const ids = this.records.apis().length
      ? [
          'action.giveAccess',
          'action.connect',
          `create.${DATABASE}`,
          'action.refused',
        ]
      : [`create.${DATABASE}`];
    return ids.flatMap(id => this.actions().filter(entry => entry.id === id));
  });

  private t(key: string, params?: Record<string, unknown>): string {
    return this.transloco.translate(key, params);
  }

  /** One for each API; without a name it asks which one by listing them. */
  private accessActions(): PaletteEntry[] {
    if (![KEYS, ROLES].every(page => this.records.offers(page))) return [];
    const apis = this.records.apis();
    const words =
      'share, allow, grant, permission, hand over, new key, connect app, dashboard';
    const only = apis.length === 1 ? apis[0] : undefined;
    return [
      ...(apis.length
        ? [
            {
              id: 'action.giveAccess',
              kind: 'action' as const,
              label: this.t('commandPalette.commands.giveAccess'),
              names: ['Share'],
              words,
              ...(only
                ? { run: () => this.openGiveAccess(only) }
                : {
                    fill: this.t('commandPalette.commands.giveAccessTo', {
                      api: '',
                    }),
                  }),
            },
          ]
        : []),
      ...(only ? [] : apis).map(api => ({
        id: `action.giveAccess.${api.id}`,
        kind: 'action' as const,
        label: this.t('commandPalette.commands.giveAccessTo', {
          api: api.label,
        }),
        names: [
          this.t('commandPalette.commands.giveAccessTo', { api: api.name }),
        ],
        words,
        low: true,
        run: () => this.openGiveAccess(api),
      })),
    ];
  }

  private openGiveAccess(api: ApiRow): void {
    this.giveAccess
      .open({
        serviceId: api.id,
        serviceName: api.name,
        serviceLabel: api.label,
        serviceType: api.type,
      })
      .subscribe();
  }

  /** To the instructions of the one server there is, or to making one. */
  private connectActions(): PaletteEntry[] {
    if (!this.records.offers(MCP)) return [];
    const servers = this.records.services().filter(s => s.type === 'mcp');
    return [
      {
        id: 'action.connect',
        kind: 'action',
        label: this.t('commandPalette.commands.connectAgent'),
        words:
          'claude code, copilot, vs code, windsurf, gemini, mcp client, agent',
        ...(servers.length === 1
          ? { path: `${MCP}/${servers[0].id}`, query: { tab: 'connect' } }
          : { path: servers.length ? MCP : `${MCP}/${ROUTES.CREATE}` }),
      },
    ];
  }

  private stopOrStart(key: KeyRecord): PaletteEntry {
    const verb = key.isActive ? 'stop' : 'start';
    return {
      id: `action.key.${key.id}`,
      kind: 'action',
      label: this.t(`commandPalette.commands.${verb}`, { name: key.name }),
      names: [this.t(`commandPalette.commands.${verb}Key`)],
      words: key.isActive
        ? 'revoke key, disable key, deactivate key, block key, lost key, turn off key, pause key'
        : 'enable key, activate key, turn on key, resume key',
      low: true,
      run: () => this.switchKey(key),
    };
  }

  private replaceKey(key: KeyRecord): PaletteEntry {
    return {
      id: `action.replace.${key.id}`,
      kind: 'action',
      label: this.t('commandPalette.commands.replace', { name: key.name }),
      names: [this.t('apps.key.replace')],
      words: 'rotate key, new key, lost key, regenerate key, refresh key',
      low: true,
      path: `${KEYS}/${key.id}`,
      query: { replace: 1 },
    };
  }

  private switchKey(key: KeyRecord): void {
    const active = !key.isActive;
    const verb = active ? 'start' : 'stop';
    this.dialog
      .open(DfConfirmDialogComponent, {
        data: {
          title: `commandPalette.${verb}.title`,
          message: `commandPalette.${verb}.message`,
          confirm: `commandPalette.commands.${verb}Key`,
          item: key.name,
          destructive: !active,
        },
      })
      .afterClosed()
      .pipe(
        filter(Boolean),
        switchMap(() =>
          this.http.patch<{ isActive?: boolean }>(
            `${URLS.APP}/${key.id}`,
            { isActive: active },
            { params: { fields: 'id,is_active' } }
          )
        )
      )
      // A refused request raises its own message.
      .subscribe(saved => {
        this.records.refresh();
        if (saved?.isActive !== active) return;
        this.snackbar.openSnackBar(`commandPalette.${verb}.done`, 'success');
        // A page about keys still shows how it was.
        if (this.router.url.startsWith(KEYS)) this.reopen(this.router.url);
      });
  }

  private reopen(url: string): void {
    void this.router
      .navigateByUrl(`/${ROUTES.HOME}`, { skipLocationChange: true })
      .then(left => left && this.router.navigateByUrl(url));
  }

  private settings(): PaletteEntry[] {
    const command = (id: string, label: string, run: () => void) => ({
      id: `setting.${id}`,
      kind: 'setting' as const,
      label,
      words: this.t(`commandPalette.keywords.${id.split('.')[0]}`),
      run,
    });
    const modes: ThemeMode[] = ['light', 'dark', 'system'];
    return [
      ...modes.map(mode =>
        command(
          `theme.${mode}`,
          `${this.t('theme.label')}: ${this.t(`theme.${mode}`)}`,
          () => {
            this.theme.setPhosphorMode(false);
            this.theme.setMode(mode);
          }
        )
      ),
      command('presentation', this.t('presentation.toggle'), () =>
        this.presentation.toggle()
      ),
      command(
        'cleanReload',
        this.t('commandPalette.commands.cleanReload'),
        () => void this.update.clearAndReload()
      ),
      {
        ...command('profile', this.t('nav.profile.header'), () => undefined),
        path: `/${ROUTES.PROFILE}`,
        run: undefined,
      },
      command('logout', this.t('nav.logout.header'), () => this.auth.logout()),
    ];
  }
}
