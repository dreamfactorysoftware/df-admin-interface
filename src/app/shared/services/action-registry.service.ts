import { Injectable, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, Observable, forkJoin, of } from 'rxjs';
import { catchError, map, tap } from 'rxjs';
import { BASE_URL } from '../constants/urls';
import { ROUTES } from '../types/routes';
import { silent } from '../utilities/http-contexts';
import { TranslocoService } from '@ngneat/transloco';
import { SemanticAvailabilityService } from 'src/app/adf-semantic-catalog/semantic-availability.service';

/**
 * The command palette (Cmd/Ctrl-K) and the sidebar should never drift, so
 * every reachable target - real objects AND verbs - is registered here once.
 * The palette fuzzy-indexes this registry; the same verb list can later back
 * the "+ new" affordances so nav and palette stay in lockstep (spec move 5).
 */

export type PaletteKind = 'action' | 'service' | 'role' | 'key' | 'mcp' | 'doc';

export interface PaletteItem {
  /** Stable id for trackBy + recents dedupe. */
  id: string;
  kind: PaletteKind;
  /** Primary line (object name or verb). Already human, not a key. */
  label: string;
  /** Second line: service type, description or section. */
  sublabel?: string;
  /** Router path the item navigates to on Enter. */
  path: string;
  /** Extra tokens folded into the fuzzy match (type, synonyms). */
  keywords?: string;
  /** Satisfies CDK ListKeyManagerOption; never set (no item is disabled). */
  disabled?: boolean;
}

/** Named when shown: `labelKey`, or the sidebar name of its page. */
type StaticItem = Omit<PaletteItem, 'label'> & { labelKey?: string };

export interface PaletteGroup {
  /** i18n key for the group micro-header. */
  labelKey: string;
  kind: PaletteKind;
  items: PaletteItem[];
}

interface ServiceRow {
  id: number;
  name: string;
  label?: string;
  type: string;
}
interface RoleRow {
  id: number;
  name: string;
  description?: string;
}
interface AppRow {
  id: number;
  name: string;
  description?: string;
}

/** The log files; the sidebar lists them under System. */
const LOGS_PATH = `/${ROUTES.ADMIN_SETTINGS}/${ROUTES.LOGS}`;

const RECENTS_KEY = 'df.commandPalette.recents';
const RECENTS_MAX = 6;

// Group render + fuzzy tie-break order. Actions first (a verb the operator
// typed is almost always the intent), then objects, then plain nav jumps.
// Groups whose only hits are fuzzy subsequence matches follow the groups
// with a label or exact keyword hit, in the same order.
const GROUP_ORDER: PaletteKind[] = [
  'action',
  'service',
  'role',
  'key',
  'mcp',
  'doc',
];

const OBJECT_KINDS: PaletteKind[] = ['service', 'role', 'key', 'mcp'];

const SEMANTIC_CATALOG_JUMP = 'jump.semantic-catalog';

/** Match tiers, strongest first (see rank()). */
const TIER_LABEL = 3;
const TIER_KEYWORD = 2;
const TIER_FUZZY = 1;

const GROUP_LABEL: Record<PaletteKind, string> = {
  action: 'commandPalette.groups.actions',
  service: 'commandPalette.groups.services',
  role: 'commandPalette.groups.roles',
  key: 'commandPalette.groups.keys',
  mcp: 'commandPalette.groups.mcp',
  doc: 'commandPalette.groups.docs',
};

@Injectable({ providedIn: 'root' })
export class ActionRegistryService {
  private http = inject(HttpClient);
  private transloco = inject(TranslocoService);
  /** The semantic catalog jump shows only where its nav entry does. */
  private semanticAvailable = toSignal(
    inject(SemanticAvailabilityService).available$,
    { initialValue: false }
  );

  // Objects are cached after the first load so reopening the palette is
  // instant; refresh() re-pulls when the overlay opens to catch new objects.
  private objects$ = new BehaviorSubject<PaletteItem[]>([]);
  private loaded = false;

  /**
   * Static verbs + route jumps. Paths reuse the exact ROUTES combinations the
   * existing search service and nav already navigate, so no link can dangle.
   * `keywords` carries synonyms an operator might type instead of the label.
   */
  private readonly verbs: StaticItem[] = [
    {
      id: 'verb.new-service',
      kind: 'action',
      labelKey: 'setup.createApi',
      path: `/${ROUTES.API_CONNECTIONS}/${ROUTES.API_TYPES}/${ROUTES.DATABASE}/${ROUTES.CREATE}`,
      keywords:
        'create add new service database connection datasource generate connect',
    },
    {
      id: 'verb.new-role',
      kind: 'action',
      labelKey: 'setup.action.role',
      path: `/${ROUTES.API_CONNECTIONS}/${ROUTES.ROLE_BASED_ACCESS}/${ROUTES.CREATE}`,
      keywords: 'create add new rbac permission scope access',
    },
    {
      id: 'verb.new-key',
      kind: 'action',
      labelKey: 'setup.action.key',
      path: `/${ROUTES.API_CONNECTIONS}/${ROUTES.API_KEYS}/${ROUTES.CREATE}`,
      keywords: 'create add new api app token credential apikey',
    },
    {
      id: 'verb.expose-mcp',
      kind: 'action',
      labelKey: 'setup.action.mcp',
      path: `/${ROUTES.AI}/${ROUTES.AI_MCP}/${ROUTES.CREATE}`,
      keywords: 'add new expose tool agent model context protocol ai',
    },
    {
      id: 'verb.view-logs',
      kind: 'action',
      labelKey: 'commandPalette.commands.viewLogs',
      path: LOGS_PATH,
      keywords: 'log debug trace error output',
    },
    {
      id: 'verb.new-limit',
      kind: 'action',
      labelKey: 'setup.action.limit',
      path: `/${ROUTES.API_SECURITY}/${ROUTES.RATE_LIMITING}/${ROUTES.CREATE}`,
      keywords: 'create add new throttle 429 limit quota',
    },
    {
      id: 'verb.new-script',
      kind: 'action',
      labelKey: 'setup.action.script',
      path: `/${ROUTES.API_CONNECTIONS}/${ROUTES.EVENT_SCRIPTS}/${ROUTES.CREATE}`,
      keywords: 'create add new event hook lifecycle php python nodejs',
    },
  ];

  /**
   * Route jumps ("go to area"). Home deletes its nav-mirror cards precisely
   * because this belongs in Cmd-K (spec 3.1).
   */
  private readonly jumps: StaticItem[] = [
    {
      id: 'jump.home',
      kind: 'doc',
      path: `/${ROUTES.HOME}`,
      keywords: 'dashboard start overview',
    },
    {
      id: 'jump.api-connections',
      kind: 'doc',
      path: `/${ROUTES.API_CONNECTIONS}`,
      keywords: 'services build database',
    },
    {
      id: 'jump.api-docs',
      kind: 'doc',
      path: `/${ROUTES.API_CONNECTIONS}/${ROUTES.API_DOCS}`,
      keywords: 'swagger openapi try reference',
    },
    {
      id: 'jump.roles',
      kind: 'doc',
      path: `/${ROUTES.API_CONNECTIONS}/${ROUTES.ROLE_BASED_ACCESS}`,
      keywords: 'rbac access permission scope',
    },
    {
      id: 'jump.keys',
      kind: 'doc',
      path: `/${ROUTES.API_CONNECTIONS}/${ROUTES.API_KEYS}`,
      keywords: 'apps tokens credentials',
    },
    {
      id: 'jump.rate-limiting',
      kind: 'doc',
      path: `/${ROUTES.API_SECURITY}/${ROUTES.RATE_LIMITING}`,
      keywords: 'throttle quota 429 security',
    },
    {
      id: 'jump.aauth',
      kind: 'doc',
      path: `/${ROUTES.API_SECURITY}/${ROUTES.AAUTH}`,
      keywords:
        'agent agents ai auth authorization oauth delegation consent grants scopes signature http message signatures jwt jwks ed25519 mcp person server',
    },
    {
      id: 'jump.data-masking',
      kind: 'doc',
      path: `/${ROUTES.API_SECURITY}/${ROUTES.DATA_MASKING}`,
      // Hidden match terms (never shown): what admins type for this,
      // including the regulated-data acronyms the UI copy avoids.
      keywords:
        'pii phi pci mask masking redact sensitive personal data privacy anonymize obfuscate hide classification columns hipaa gdpr',
    },
    {
      id: 'jump.compliance',
      kind: 'doc',
      path: `/${ROUTES.API_SECURITY}/${ROUTES.COMPLIANCE}`,
      keywords:
        'baseline hipaa phi pci dss gdpr soc 2 soc2 iso 27001 glba cjis audit evidence pii',
    },
    {
      id: 'jump.ai',
      kind: 'doc',
      path: `/${ROUTES.AI}`,
      keywords: 'llm model agent chat',
    },
    {
      id: 'jump.ai-usage',
      kind: 'doc',
      path: `/${ROUTES.AI}/${ROUTES.AI_USAGE}`,
      keywords: 'cost spend tokens metering',
    },
    {
      id: SEMANTIC_CATALOG_JUMP,
      kind: 'doc',
      path: `/${ROUTES.AI}/${ROUTES.AI_SEMANTIC_CATALOG}`,
      keywords:
        'glossary dictionary meaning definition definitions term terms metric metrics kpi synonyms vocabulary verified query queries notes ai agent agents mcp',
    },
    {
      id: 'jump.event-scripts',
      kind: 'doc',
      path: `/${ROUTES.API_CONNECTIONS}/${ROUTES.EVENT_SCRIPTS}`,
      keywords: 'hooks lifecycle scripting',
    },
    {
      id: 'jump.scheduler',
      kind: 'doc',
      path: `/${ROUTES.SYSTEM_SETTINGS}/${ROUTES.SCHEDULER}`,
      keywords: 'cron task job schedule',
    },
    {
      id: 'jump.logs',
      kind: 'doc',
      labelKey: `nav.${ROUTES.SYSTEM_SETTINGS}.${ROUTES.FILE_LOGS}.nav`,
      path: LOGS_PATH,
      keywords: 'debug trace output',
    },
    {
      id: 'jump.admins',
      kind: 'doc',
      path: `/${ROUTES.ADMIN_SETTINGS}/${ROUTES.ADMINS}`,
      keywords: 'administrators team users',
    },
    {
      id: 'jump.users',
      kind: 'doc',
      path: `/${ROUTES.ADMIN_SETTINGS}/${ROUTES.USERS}`,
      keywords: 'accounts people',
    },
  ];

  /** Pull objects from the real endpoints. Silent on failure - a partial
   *  index still beats blocking the palette on one dead call. */
  refresh(): Observable<PaletteItem[]> {
    return forkJoin({
      services: this.http
        .get<{ resource: ServiceRow[] }>(`${BASE_URL}/system/service`, {
          params: { fields: 'id,name,label,type', sort: 'name', limit: '500' },
          context: silent(),
        })
        .pipe(catchError(() => of({ resource: [] as ServiceRow[] }))),
      roles: this.http
        .get<{ resource: RoleRow[] }>(`${BASE_URL}/system/role`, {
          params: { fields: 'id,name,description', sort: 'name', limit: '500' },
          context: silent(),
        })
        .pipe(catchError(() => of({ resource: [] as RoleRow[] }))),
      apps: this.http
        .get<{ resource: AppRow[] }>(`${BASE_URL}/system/app`, {
          params: { fields: 'id,name,description', sort: 'name', limit: '500' },
          context: silent(),
        })
        .pipe(catchError(() => of({ resource: [] as AppRow[] }))),
    }).pipe(
      map(({ services, roles, apps }) => {
        const items: PaletteItem[] = [];
        for (const s of services.resource ?? []) {
          // MCP services split into their own group; everything else is a
          // plain service. One /system/service pull feeds both.
          const isMcp = s.type === 'mcp';
          items.push({
            id: `service.${s.id}`,
            kind: isMcp ? 'mcp' : 'service',
            label: s.label || s.name,
            sublabel: s.type,
            path: `/${ROUTES.API_CONNECTIONS}/${ROUTES.API_DOCS}/${s.name}`,
            keywords: `${s.name} ${s.type}`,
          });
        }
        for (const r of roles.resource ?? []) {
          items.push({
            id: `role.${r.id}`,
            kind: 'role',
            label: r.name,
            sublabel: r.description || undefined,
            path: `/${ROUTES.API_CONNECTIONS}/${ROUTES.ROLE_BASED_ACCESS}/${r.id}`,
            keywords: 'role rbac access',
          });
        }
        for (const a of apps.resource ?? []) {
          items.push({
            id: `key.${a.id}`,
            kind: 'key',
            label: a.name,
            sublabel: a.description || undefined,
            path: `/${ROUTES.API_CONNECTIONS}/${ROUTES.API_KEYS}/${a.id}`,
            keywords: 'api key app token credential',
          });
        }
        return items;
      }),
      tap(items => {
        this.objects$.next(items);
        this.loaded = true;
      })
    );
  }

  /** Full static + dynamic index. */
  private all(): PaletteItem[] {
    const jumps = this.semanticAvailable()
      ? this.jumps
      : this.jumps.filter(j => j.id !== SEMANTIC_CATALOG_JUMP);
    return [
      ...this.verbs.map(verb => this.named(verb)),
      ...this.objects$.value,
      ...jumps.map(jump => this.named(jump)),
    ];
  }

  /** A page carries the sidebar's name. */
  private named({ labelKey, ...item }: StaticItem): PaletteItem {
    const key = labelKey ?? `nav${item.path.replace(/\//g, '.')}.nav`;
    return { ...item, label: this.transloco.translate(key) };
  }

  /**
   * Grouped fuzzy results for a query. Empty query returns nothing - the
   * component renders the context-aware empty state instead.
   */
  query(term: string): PaletteGroup[] {
    const q = term.trim().toLowerCase();
    if (!q) {
      return [];
    }
    const scored = this.all()
      .map(item => ({ item, ...this.rank(q, item) }))
      .filter(entry => entry.score > 0)
      .sort((a, b) => b.tier - a.tier || b.score - a.score);

    const byKind = new Map<PaletteKind, PaletteItem[]>();
    // Best tier per group: a group whose only hits are fuzzy subsequence
    // matches goes after every group with a label or exact keyword hit.
    const bestTier = new Map<PaletteKind, number>();
    for (const { item, tier } of scored) {
      const bucket = byKind.get(item.kind) ?? [];
      // Cap each group so one huge object type cannot bury the others.
      if (bucket.length < 8) {
        bucket.push(item);
        byKind.set(item.kind, bucket);
      }
      bestTier.set(item.kind, Math.max(bestTier.get(item.kind) ?? 0, tier));
    }
    const strong = (kind: PaletteKind) =>
      (bestTier.get(kind) ?? 0) > TIER_FUZZY ? 0 : 1;
    return GROUP_ORDER.filter(kind => byKind.has(kind))
      .sort((a, b) => strong(a) - strong(b))
      .map(kind => ({
        kind,
        labelKey: GROUP_LABEL[kind],
        items: byKind.get(kind)!,
      }));
  }

  /**
   * Context-aware empty state: recent picks first, then the actions most
   * likely next for the current route. Falls back to core verbs everywhere.
   */
  emptyState(currentUrl: string): PaletteGroup[] {
    const groups: PaletteGroup[] = [];
    const recents = this.getRecents();
    if (recents.length) {
      groups.push({
        kind: 'doc',
        labelKey: 'commandPalette.groups.recent',
        items: recents,
      });
    }
    const suggested = this.suggestFor(currentUrl);
    if (suggested.length) {
      groups.push({
        kind: 'action',
        labelKey: 'commandPalette.groups.suggested',
        items: suggested,
      });
    }
    return groups;
  }

  /** Route-aware "likely next action" heuristic over the static verb list. */
  private suggestFor(url: string): PaletteItem[] {
    const verb = (id: string) => this.verbs.find(v => v.id === id);
    const jump = (id: string) => this.jumps.find(j => j.id === id);
    let ids: Array<StaticItem | undefined>;
    if (url.includes(ROUTES.API_KEYS)) {
      ids = [verb('verb.new-key'), jump('jump.roles'), verb('verb.new-role')];
    } else if (url.includes(ROUTES.ROLE_BASED_ACCESS)) {
      ids = [verb('verb.new-role'), verb('verb.new-key'), jump('jump.ai')];
    } else if (url.includes(ROUTES.AI)) {
      ids = [
        verb('verb.expose-mcp'),
        jump('jump.ai-usage'),
        jump('jump.roles'),
      ];
    } else if (url.includes(ROUTES.RATE_LIMITING)) {
      ids = [
        verb('verb.new-limit'),
        jump('jump.roles'),
        verb('verb.view-logs'),
      ];
    } else if (url.includes(ROUTES.API_DOCS)) {
      ids = [verb('verb.new-key'), verb('verb.new-role'), jump('jump.ai')];
    } else {
      ids = [verb('verb.new-service'), verb('verb.new-key'), jump('jump.ai')];
    }
    return ids
      .filter((i): i is StaticItem => !!i)
      .map(item => this.named(item));
  }

  /**
   * How well an item matches: the tier first (label hit, then a whole-word
   * keyword hit such as "pii", then a fuzzy subsequence), the score within
   * it. An exact keyword is what an admin types for a page ("pii" for data
   * masking), so it outranks letters that merely appear in order.
   */
  private rank(q: string, item: PaletteItem): { tier: number; score: number } {
    const label = item.label.toLowerCase();
    if (label.startsWith(q) || label.includes(q)) {
      return { tier: TIER_LABEL, score: this.score(q, item) };
    }
    const keywords = ` ${(item.keywords ?? '').toLowerCase()} `;
    const at = keywords.indexOf(` ${q} `);
    if (at >= 0) {
      // Earlier keywords are the item's main terms.
      return { tier: TIER_KEYWORD, score: 1000 - at };
    }
    return { tier: TIER_FUZZY, score: this.score(q, item) };
  }

  /**
   * Fuzzy subsequence score. Rewards a prefix hit, contiguous runs, and
   * word-boundary starts; a plain substring in keywords still scores. Returns
   * 0 when the query is not a subsequence of label+keywords.
   */
  private score(q: string, item: PaletteItem): number {
    const label = item.label.toLowerCase();
    const hay = `${label} ${item.keywords ?? ''}`.toLowerCase();

    // Strong, cheap signals first.
    if (label.startsWith(q)) {
      return 1000 - label.length;
    }
    if (label.includes(q)) {
      return 700 - label.indexOf(q);
    }

    // Subsequence walk over the full haystack.
    let hi = 0;
    let score = 0;
    let streak = 0;
    let matched = 0;
    for (let qi = 0; qi < q.length; qi++) {
      const ch = q[qi];
      let found = -1;
      for (let k = hi; k < hay.length; k++) {
        if (hay[k] === ch) {
          found = k;
          break;
        }
      }
      if (found === -1) {
        return 0;
      }
      matched++;
      const boundary = found === 0 || hay[found - 1] === ' ';
      if (found === hi && qi > 0) {
        streak++;
        score += 8 + streak * 2;
      } else {
        streak = 0;
        score += boundary ? 6 : 2;
      }
      hi = found + 1;
    }
    return matched === q.length ? Math.max(1, score) : 0;
  }

  // --- Recents (localStorage; survives reloads, per-browser) ----------------

  getRecents(): PaletteItem[] {
    try {
      const raw = localStorage.getItem(RECENTS_KEY);
      if (!raw) {
        return [];
      }
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        return [];
      }
      // By id: names change, and a deleted record has no page any more.
      const known = new Map(this.all().map(item => [item.id, item]));
      return (parsed as PaletteItem[])
        .map(item => known.get(item.id) ?? item)
        .filter(
          item =>
            known.has(item.id) ||
            !this.loaded ||
            !OBJECT_KINDS.includes(item.kind)
        );
    } catch {
      return [];
    }
  }

  pushRecent(item: PaletteItem): void {
    try {
      const next = [
        item,
        ...this.getRecents().filter(r => r.id !== item.id),
      ].slice(0, RECENTS_MAX);
      localStorage.setItem(RECENTS_KEY, JSON.stringify(next));
    } catch {
      // Storage disabled/full - recents are a nicety, never fatal.
    }
  }

  get isLoaded(): boolean {
    return this.loaded;
  }
}
