import { HttpClient } from '@angular/common/http';
import { DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { TranslocoService } from '@ngneat/transloco';
import { take } from 'rxjs';
import { DfApiHealthService } from '../adf-home/df-home-health/df-api-health.service';
import { injectCheckedApis } from '../adf-home/df-home-health/checked-apis';
import {
  serverText,
  troublesOf,
  wrongParts,
} from '../adf-home/df-home-health/health-words';
import { sayOf } from '../shared/rules/say';
import { DfCallersService } from '../shared/access/df-callers.service';
import { DfPaywallService } from '../shared/services/df-paywall.service';
import { DfSystemConfigDataService } from '../shared/services/df-system-config-data.service';
import { shortTime } from '../shared/calls/when';
import { parseDfDate } from '../shared/utilities/access-usage';
import { DfRulesService } from '../shared/rules/df-rules.service';
import { DfSetupService } from '../shared/setup/df-setup.service';
import { DfMayOpenService } from '../shared/shell/may-open.service';
import { SERVICE_GROUPS } from '../shared/constants/serviceGroups';
import { BASE_URL } from '../shared/constants/urls';
import { ROUTES } from '../shared/types/routes';
import { silent } from '../shared/utilities/http-contexts';

const CONFIG = `/${ROUTES.SYSTEM_SETTINGS}/${ROUTES.CONFIG}`;
const SECURITY = `/${ROUTES.API_SECURITY}`;
const APIS = `/${ROUTES.API_CONNECTIONS}`;
const ADMIN = `/${ROUTES.ADMIN_SETTINGS}`;
const AI = `/${ROUTES.AI}`;
const HEALTH = `/${ROUTES.SYSTEM_SETTINGS}/${ROUTES.HEALTH}`;
const CHECK = `${HEALTH}#check`;
const KEYS = `${APIS}/${ROUTES.API_KEYS}`;

/** Lists whose length says enough: one small request each. */
const LISTS: Record<string, [resource: string, field: string]> = {
  [`${APIS}/${ROUTES.EVENT_SCRIPTS}`]: ['event_script', 'name'],
  [`${APIS}/${ROUTES.ROLE_BASED_ACCESS}`]: ['role', 'id'],
  [`${ADMIN}/${ROUTES.USERS}`]: ['user', 'id'],
  [`${ADMIN}/${ROUTES.ADMINS}`]: ['admin', 'id'],
  [`${CONFIG}/${ROUTES.CORS}`]: ['cors', 'id'],
  [`${CONFIG}/${ROUTES.EMAIL_TEMPLATES}`]: ['email_template', 'id'],
  [`${CONFIG}/${ROUTES.GLOBAL_LOOKUP_KEYS}`]: ['lookup', 'id'],
  [`${SECURITY}/${ROUTES.RATE_LIMITING}`]: ['limit', 'id'],
  [`/${ROUTES.SYSTEM_SETTINGS}/${ROUTES.SCHEDULER}`]: ['scheduler', 'id'],
};
/** Lists of services, which the setup has read already. */
const SERVICES: Record<string, string[]> = {
  [`${AI}/${ROUTES.AI_MCP}`]: SERVICE_GROUPS[ROUTES.AI_MCP],
  [`${AI}/${ROUTES.AI_CONNECTIONS}`]: SERVICE_GROUPS[ROUTES.AI_CONNECTIONS],
  [`${AI}/${ROUTES.AI_CHAT_SERVICES}`]: SERVICE_GROUPS[ROUTES.AI_CHAT_SERVICES],
  [`${SECURITY}/${ROUTES.AUTHENTICATION}`]:
    SERVICE_GROUPS[ROUTES.AUTHENTICATION],
};

/**
 * The one thing to know about a page before it is opened: how many there are,
 * what is set. Empty while it is not known, and for whoever may not open it.
 */
export function injectFacts(): (path: string) => string {
  const http = inject(HttpClient);
  const may = inject(DfMayOpenService);
  const setup = inject(DfSetupService);
  const rules = inject(DfRulesService);
  const callers = inject(DfCallersService);
  const health = inject(DfApiHealthService);
  const checked = injectCheckedApis().rows;
  const paywall = inject(DfPaywallService);
  const transloco = inject(TranslocoService);
  const destroyRef = inject(DestroyRef);
  const environment = toSignal(inject(DfSystemConfigDataService).environment$);
  const platform = computed(() => environment()?.platform);
  const lengths = signal<Record<string, number>>({});
  const asked = new Set<string>();

  effect(
    () => {
      const license = platform()?.license;
      if (!license) return;
      const found = (path: string, count: number) =>
        lengths.update(all => ({ ...all, [path]: count }));
      if (!asked.has(KEYS) && may.mayOpen(KEYS)) {
        asked.add(KEYS);
        callers
          .all()
          .pipe(take(1), takeUntilDestroyed(destroyRef))
          .subscribe({
            next: all => found(KEYS, all.length),
            error: () => undefined,
          });
      }
      if (!asked.has(HEALTH) && may.mayOpen(HEALTH)) {
        asked.add(HEALTH);
        health.askServer();
      }
      // The same check as on Rules and on its own page, so that all three say
      // the same. What costs money is not called.
      if (asked.has(HEALTH) && !asked.has(CHECK) && checked().length) {
        asked.add(CHECK);
        health.refresh(checked());
      }
      for (const [path, [resource, field]] of Object.entries(LISTS)) {
        if (
          asked.has(path) ||
          !may.mayOpen(path) ||
          paywall.isFeatureLocked(path, license)
        ) {
          continue;
        }
        asked.add(path);
        http
          .get<{ meta?: { count?: number } }>(
            `${BASE_URL}/system/${resource}`,
            {
              params: { fields: field, limit: 1, include_count: true },
              context: silent(),
            }
          )
          .pipe(takeUntilDestroyed(destroyRef))
          .subscribe({
            next: ({ meta }) => {
              if (typeof meta?.count === 'number') found(path, meta.count);
            },
            // The page itself says what is wrong.
            error: () => undefined,
          });
      }
    },
    { allowSignalWrites: true }
  );

  const t = (key: string, params = {}) =>
    transloco.translate(`everything.facts.${key}`, params);
  const number = (n: number | undefined, none = 'none') =>
    n === undefined ? '' : n ? n.toLocaleString('en-US') : t(none);
  const abouts = computed(() => {
    const book = rules.book();
    return book ? book.apis.flatMap(api => book.about(api) ?? []) : [];
  });

  const others: Record<string, () => string> = {
    [HEALTH]: () => {
      const translate = (key: string, params?: Record<string, unknown>) =>
        transloco.translate(key, params);
      const time = (at: string) => shortTime(parseDfDate(at));
      const check = health.check();
      // On its way: nothing is said before it is known.
      if (check && !check.at) return '';
      const server = health.server();
      const [worst] = troublesOf(
        (check?.failed ?? []).map(({ label }) => label),
        wrongParts(server?.parts ?? [], translate, time),
        sayOf(transloco)
      );
      if (worst) return worst;
      if (check?.answered) return t('works');
      return serverText(server, translate, time)?.text ?? '';
    },
    [`${APIS}/${ROUTES.API_TYPES}`]: () => number(setup.state()?.rows.length),
    [KEYS]: () => number(lengths()[KEYS]),
    [`${SECURITY}/${ROUTES.DATA_MASKING}`]: () => {
      const book = rules.book();
      // The number of every other page: what reaches somebody.
      const open = (book?.apis ?? []).reduce(
        (n, api) => n + (book?.toCheck(api).now.length ?? 0),
        0
      );
      return open ? t('open', { n: open }) : '';
    },
    [`${SECURITY}/${ROUTES.DECIDERS}`]: () =>
      number(
        abouts().length
          ? new Set(
              abouts().flatMap(({ deciders }) =>
                deciders.map(({ name }) => name)
              )
            ).size
          : undefined
      ),
    [`${CONFIG}/${ROUTES.CACHE}`]: () => platform()?.cacheDriver ?? '',
    [`${CONFIG}/${ROUTES.SYSTEM_INFO}`]: () =>
      [platform()?.license?.toLowerCase(), platform()?.version]
        .filter(Boolean)
        .join(', ')
        .replace(/^./, first => first.toUpperCase()),
  };

  return path => {
    if (path in LISTS) return number(lengths()[path]);
    if (path.endsWith(`/${ROUTES.AI_MCP}`)) {
      // Agents without a server stand in that list as well.
      const n = setup.countIn(SERVICES[path]);
      return n ? t(n === 1 ? 'server' : 'servers', { n }) : '';
    }
    if (path in SERVICES) {
      return number(
        setup.countIn(SERVICES[path]),
        path.endsWith(ROUTES.AUTHENTICATION) ? 'off' : 'none'
      );
    }
    return others[path]?.() ?? '';
  };
}
