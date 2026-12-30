import { isBuiltIn } from '../../utilities/built-in-key';
import { Injectable, Injector, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { TranslocoService } from '@ngneat/transloco';
import { DfAuthService } from 'src/app/adf-user-management/services/df-auth.service';
import { DfGiveAccessDialog } from '../../access/df-give-access-dialog';
import { AppUpdateService } from '../../services/app-update.service';
import { DfPresentationService } from '../../services/df-presentation.service';
import { DfThemeService, ThemeMode } from '../../services/df-theme.service';
import { ApiRow } from '../../setup/setup.types';
import { Nav } from '../../types/nav';
import { ROUTES } from '../../types/routes';
import { shortTime } from '../../calls/when';
import { parseDfDate } from '../../utilities/access-usage';
import { isApiAddress } from '../../utilities/api-description';
import { healthDoor } from '../doors';
import { DfMayOpenService } from '../may-open.service';
import {
  addressesIn,
  toOrigins,
} from 'src/app/adf-config/df-cors/cors-address';
import { PaletteEntry } from './palette-index';
import {
  CORS,
  KeyRecord,
  PaletteRecordsService,
} from './palette-records.service';
import { PAGE_NAMES, PAGE_WORDS } from './palette-words';

const APIS = `/${ROUTES.API_CONNECTIONS}`;
const DATABASE = `${APIS}/${ROUTES.API_TYPES}/${ROUTES.DATABASE}`;
const KEYS = `${APIS}/${ROUTES.API_KEYS}`;
const ROLES = `${APIS}/${ROUTES.ROLE_BASED_ACCESS}`;
const SCRIPTS = `${APIS}/${ROUTES.EVENT_SCRIPTS}`;
const DOCS = `${APIS}/${ROUTES.API_DOCS}`;
const LIMITS = `/${ROUTES.API_SECURITY}/${ROUTES.RATE_LIMITING}`;
const USERS = `/${ROUTES.ADMIN_SETTINGS}/${ROUTES.USERS}`;
const MCP = `/${ROUTES.AI}/${ROUTES.AI_MCP}`;
const ACTIVITY = `/${ROUTES.ACTIVITY}`;
const TYPES = `${APIS}/${ROUTES.API_TYPES}`;
const ADMINS = `/${ROUTES.ADMIN_SETTINGS}/${ROUTES.ADMINS}`;
const SIGN_ON = `/${ROUTES.API_SECURITY}/${ROUTES.AUTHENTICATION}`;
const TASKS = `/${ROUTES.SYSTEM_SETTINGS}/${ROUTES.SCHEDULER}`;
const TEMPLATES = `/${ROUTES.SYSTEM_SETTINGS}/${ROUTES.CONFIG}/${ROUTES.EMAIL_TEMPLATES}`;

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
    'new key, new app, add app, new token, new client',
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
  [
    CORS,
    'commandPalette.commands.createCors',
    'new cors, add cors, cors entry, allow origin, add origin, allow domain, cross-origin',
  ],
  [ADMINS, 'setup.action.admin', 'new admin, add admin, administrator'],
  [
    MCP,
    'commandPalette.commands.createMcp',
    'new mcp server, add mcp server, new agent',
  ],
  [
    SIGN_ON,
    'setup.action.sso',
    'new sso, single sign-on, add provider, saml, oidc, oauth, ldap',
  ],
  [TASKS, 'setup.action.task', 'new task, new job, cron, schedule a task'],
  [
    TEMPLATES,
    'nav.system-settings.config.email-templates.create.nav',
    'new template, new email, add template',
  ],
  [
    `/${ROUTES.AI}/${ROUTES.AI_CONNECTIONS}`,
    'commandPalette.commands.createAi',
    'new model, add model, openai, anthropic, ollama, llm',
  ],
  [
    `/${ROUTES.AI}/${ROUTES.AI_CHAT_SERVICES}`,
    'nav.ai.chat-services.create.nav',
    'new chat',
  ],
  [
    `${TYPES}/${ROUTES.SCRIPTING}`,
    'nav.api-connections.api-types.scripting.create.nav',
    'new script api, code',
  ],
  [
    `${TYPES}/${ROUTES.NETWORK}`,
    'nav.api-connections.api-types.network.create.nav',
    'new http api, remote service, proxy, soap',
  ],
  [
    `${TYPES}/${ROUTES.FILE}`,
    'nav.api-connections.api-types.file.create.nav',
    'new file storage, s3, sftp',
  ],
];

const isRequestNumber = (text: string): boolean =>
  /^[0-9a-f]{8}-?([0-9a-f]{4}-?){3}[0-9a-f]{12}$/i.test(text);
const isAddress = (text: string): boolean =>
  /^(\d{1,3}\.){3}\d{1,3}$/.test(text) ||
  // In full or shortened; a time has neither.
  (/^[0-9a-f:.]+$/i.test(text) && /::|(:.*){7}/.test(text));

/** The pages and the things to do that the search offers this person. */
@Injectable({ providedIn: 'root' })
export class PaletteActionsService {
  private injector = inject(Injector);
  private router = inject(Router);
  private giveAccess = inject(DfGiveAccessDialog);
  private transloco = inject(TranslocoService);
  private records = inject(PaletteRecordsService);
  private nav = inject(DfMayOpenService);
  private theme = inject(DfThemeService);
  private presentation = inject(DfPresentationService);
  private update = inject(AppUpdateService);
  private auth = inject(DfAuthService);
  /** Changes when the texts do. */
  private texts = toSignal(this.transloco.selectTranslation());

  /** The sidebar, named as it names them. */
  readonly pages = computed<PaletteEntry[]>(() => {
    this.texts();
    return [...this.pagesOf(this.nav.nav()), ...this.changesPage()];
  });

  /** The half of Activity that people look for by another name. */
  private changesPage(): PaletteEntry[] {
    if (!this.records.offers(ACTIVITY)) return [];
    return [
      {
        id: 'page.changes',
        kind: 'page',
        label: this.t('commandPalette.changes'),
        type: this.t('nav.activity.nav'),
        path: ACTIVITY,
        query: { view: 'changes' },
        names: ['History', 'Audit', 'Audit log', 'Audit trail', 'Change log'],
        words:
          'who changed, recent changes, last changes, what changed, changed, deleted, who deleted, who created, who edited',
      },
    ];
  }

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
          // "Logs" are the calls first, then the files.
          order: path === ACTIVITY ? -1 : undefined,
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
      ...this.compareActions(),
      ...this.healthActions(),
      ...this.downloadActions(),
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
      ).flatMap(key => [
        this.duplicateKey(key),
        this.replaceKey(key),
        this.stopOrStart(key),
        this.deleteKey(key),
      ]),
      ...this.deleteApis(),
      ...(this.records.offers(CORS) ? this.records.cors() : []).map(
        ({ id, origin }) => ({
          id: `action.delete.cors.${id}`,
          kind: 'action' as const,
          label: this.t('commandPalette.commands.deleteCors', { origin }),
          names: ['Delete CORS'],
          words: 'remove cors, remove origin, delete origin, delete domain',
          low: true,
          careful: origin,
          path: `${CORS}/${id}`,
          query: { delete: 1 },
        })
      ),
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
        // By what it is called; "app" and the like only ask for the first one.
        words: 'share, allow, grant, permission, hand over, dashboard',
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

  /** One record as each caller gets it, on the page of a database. */
  private compareActions(): PaletteEntry[] {
    if (![DATABASE, KEYS].every(page => this.records.offers(page))) return [];
    const first = this.records
      .apis()
      .find(({ link }) => link.startsWith(`${DATABASE}/`));
    if (!first) return [];
    return [
      {
        id: 'action.compare',
        kind: 'action',
        label: this.t('commandPalette.commands.compare'),
        names: ['Compare', 'Who sees what'],
        words:
          'compare callers, side by side, difference, view as, see as, preview as, impersonate, masked for, presentation, demo',
        run: () => void this.compare(first),
      },
    ];
  }

  /** The table that shows the most, or else the first database. */
  private async compare(first: ApiRow): Promise<void> {
    const { DfCompareService } =
      await import('../../compare/df-compare.service');
    this.injector
      .get(DfCompareService)
      .suggest()
      .subscribe(found =>
        this.router.navigate([`${DATABASE}/${found?.id ?? first.id}`], {
          queryParams: { compare: found?.table ?? '' },
        })
      );
  }

  /** Its page asks the server and every API, and says how each is. */
  private healthActions(): PaletteEntry[] {
    const { path, query } = healthDoor(true);
    if (!this.nav.mayOpen(path)) return [];
    return [
      {
        id: 'action.health',
        kind: 'action',
        label: this.t('home.health.check'),
        names: ['Health', 'Status', 'OK', 'Health check'],
        words:
          'everything ok, all ok, is it up, uptime, down, outage, availability, connected, ping, monitoring, server, disk, disk space, disk full, cache down, database down, scheduler running',
        path,
        query,
      },
    ];
  }

  /** The description as a file: of an API with every table, and of what one
   *  key can call. */
  private downloadActions(): PaletteEntry[] {
    if (!this.records.offers(DOCS)) return [];
    const names = ['OpenAPI', 'Open API', 'Postman'];
    const words =
      'swagger, insomnia, postman collection, spec, specification, export api, download api, sdk';
    const ofKeys = (this.records.offers(KEYS) ? this.records.keys() : [])
      .filter(key => key.roleId !== null && !isBuiltIn(key))
      .map(key => ({
        id: `action.download.key.${key.id}`,
        kind: 'action' as const,
        label: this.t('commandPalette.commands.downloadFor', {
          name: key.name,
        }),
        names,
        words,
        low: true,
        order: 1,
        run: () => void this.saveFor(key),
      }));
    const ofApis = this.records.apis().map(api => ({
      id: `action.download.${api.id}`,
      kind: 'action' as const,
      label: this.t('commandPalette.commands.download', { api: api.label }),
      names,
      words,
      low: true,
      path: `${DOCS}/${encodeURIComponent(api.name)}`,
      query: { download: 1 },
    }));
    return [...ofApis, ...ofKeys];
  }

  /** One file for each API that the key can call, at once. */
  private async saveFor(key: KeyRecord): Promise<void> {
    const { DfKeyFilesService } =
      await import('src/app/shared/access/df-key-files.service');
    this.injector.get(DfKeyFilesService).save(key.id);
  }

  /** On its page, which asks, tries the key and keeps the note. */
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
      ...(key.isActive && { careful: key.name, under: `key.${key.id}` }),
      path: `${KEYS}/${key.id}`,
      query: { [verb]: 1 },
      order: 3,
    };
  }

  /** Its page names the keys that keep working before it asks. */
  private deleteApis(): PaletteEntry[] {
    return this.records
      .apis()
      .filter(
        ({ link }) =>
          link.startsWith(`${TYPES}/`) &&
          this.records.offers(link.slice(0, link.lastIndexOf('/')))
      )
      .map(({ id, name, label, link }) => ({
        id: `action.delete.api.${id}`,
        kind: 'action' as const,
        label: this.t('commandPalette.commands.delete', { name: label }),
        names: [
          this.t('commandPalette.commands.delete', { name }),
          this.t('commandPalette.commands.deleteApi'),
        ],
        words: 'remove api, delete service, remove service, delete database',
        low: true,
        careful: label || name,
        path: link,
        query: { delete: 1 },
        order: 4,
      }));
  }

  /** The keys that work, the one used last first, each with Stop. */
  readonly keysToStop = computed<PaletteEntry[]>(() => {
    this.texts();
    const used = this.records.keysUsed();
    // A deleted key can have had the same number.
    const last = ({ id, createdDate }: KeyRecord) => {
      const at = used.get(id);
      const made = parseDfDate(createdDate);
      return !at || (made && at < made) ? null : at;
    };
    const at = (key: KeyRecord) => last(key)?.getTime() ?? 0;
    return this.records
      .keys()
      .filter(key => key.isActive && !isBuiltIn(key))
      .sort((a, b) => at(b) - at(a) || a.name.localeCompare(b.name))
      .map(key => ({
        id: `key.${key.id}`,
        kind: 'key' as const,
        label: key.name,
        type: used.size ? shortTime(last(key)) : '',
        path: `${KEYS}/${key.id}`,
        beside: {
          ...this.stopOrStart(key),
          short: this.t('commandPalette.stop'),
        },
      }));
  });

  /** A request number or an address out of the log: those calls. */
  forCalls(text: string): PaletteEntry[] {
    const asked = text.trim();
    const filter = isRequestNumber(asked)
      ? 'number'
      : isAddress(asked)
        ? 'address'
        : null;
    if (!filter || !this.records.offers(ACTIVITY)) return [];
    return [
      {
        id: 'answer.calls',
        kind: 'answer',
        label: this.t(`commandPalette.commands.${filter}`, { text: asked }),
        path: ACTIVITY,
        query: { [filter]: asked },
      },
    ];
  }

  /** An address that was pasted: whose pages may call, on the CORS form. */
  forAddress(text: string): PaletteEntry[] {
    if (!/^https?:\/\/[^\s/.]+[^\s]*$/i.test(text.trim())) return [];
    // The description of an API is not a page that calls this server.
    if (!this.records.offers(CORS) || isApiAddress(text.trim())) return [];
    const origin = toOrigins(text.trim());
    const known = this.records
      .cors()
      .some(entry => addressesIn(entry.origin).includes(origin));
    if (known || origin === window.location.origin) return [];
    return [
      {
        id: 'answer.cors',
        kind: 'answer',
        label: this.t('commandPalette.commands.allowOrigin', { origin }),
        path: `${CORS}/${ROUTES.CREATE}`,
        query: { origin },
      },
    ];
  }

  private replaceKey(key: KeyRecord): PaletteEntry {
    return {
      id: `action.replace.${key.id}`,
      kind: 'action',
      label: this.t('commandPalette.commands.replace', { name: key.name }),
      names: [this.t('commandPalette.commands.replaceKey'), 'Leaked'],
      words:
        'leaked key, stolen key, rotate key, new key, lost key, regenerate key, refresh key',
      low: true,
      path: `${KEYS}/${key.id}`,
      query: { replace: 1 },
      order: 2,
    };
  }

  /** Its page shows who still uses it before it asks. */
  private deleteKey(key: KeyRecord): PaletteEntry {
    return {
      id: `action.delete.${key.id}`,
      kind: 'action',
      label: this.t('commandPalette.commands.delete', { name: key.name }),
      names: [this.t('commandPalette.commands.deleteKey')],
      words: 'remove key, revoke key, delete app, remove app',
      low: true,
      careful: key.name,
      path: `${KEYS}/${key.id}`,
      query: { delete: 1 },
      order: 4,
    };
  }

  private duplicateKey(key: KeyRecord): PaletteEntry {
    return {
      id: `action.duplicate.${key.id}`,
      kind: 'action',
      label: this.t('commandPalette.commands.duplicate', { name: key.name }),
      names: [this.t('commandPalette.commands.duplicateKey')],
      words: 'copy key, clone key, same key, second key',
      low: true,
      order: 1,
      run: () => void this.duplicate(key),
    };
  }

  /** The same question as on the page of the key, then the new one. */
  private async duplicate(key: KeyRecord): Promise<void> {
    // The search is on every page, what keys need is not.
    const { DfKeyControlService } =
      await import('src/app/adf-apps/key-control/df-key-control.service');
    this.injector
      .get(DfKeyControlService)
      .duplicate(key.id)
      .subscribe({
        next: id => {
          this.records.refresh();
          void this.router.navigateByUrl(`${KEYS}/${id}`);
        },
        // The interceptor has said why.
        error: () => undefined,
      });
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
