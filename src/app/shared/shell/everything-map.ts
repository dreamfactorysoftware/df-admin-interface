import { Nav } from '../types/nav';
import { ROUTES } from '../types/routes';

const APIS = `/${ROUTES.API_CONNECTIONS}`;
const SECURITY = `/${ROUTES.API_SECURITY}`;
const SYSTEM = `/${ROUTES.SYSTEM_SETTINGS}`;
const CONFIG = `${SYSTEM}/${ROUTES.CONFIG}`;
const ADMIN = `/${ROUTES.ADMIN_SETTINGS}`;
const AI = `/${ROUTES.AI}`;

export type GroupId = 'data' | 'callers' | 'limits' | 'happens' | 'server';

/**
 * Every page of the interface, in the groups of Everything. A page stands in
 * exactly one of them, whatever its address says. `path` is the old overview
 * page of a group: it opens Everything there.
 */
export const SECTIONS: ReadonlyArray<{
  id: GroupId;
  path: string;
  route: ROUTES;
  pages: readonly string[];
}> = [
  {
    id: 'data',
    path: APIS,
    route: ROUTES.API_CONNECTIONS,
    pages: [
      `${APIS}/${ROUTES.API_TYPES}`,
      `${APIS}/${ROUTES.DATA_EXPLORER}`,
      `${APIS}/${ROUTES.API_DOCS}`,
      `${SECURITY}/${ROUTES.DATA_MASKING}`,
      `${ADMIN}/${ROUTES.SCHEMA}`,
      `${APIS}/${ROUTES.EVENT_SCRIPTS}`,
      `${ADMIN}/${ROUTES.FILES}`,
      `${AI}/${ROUTES.AI_SEMANTIC_CATALOG}`,
      `${AI}/${ROUTES.AI_CONNECTIONS}`,
      `${AI}/${ROUTES.AI_CHAT_SERVICES}`,
    ],
  },
  {
    id: 'callers',
    path: ADMIN,
    route: ROUTES.ADMIN_SETTINGS,
    pages: [
      `${APIS}/${ROUTES.API_KEYS}`,
      `${APIS}/${ROUTES.ROLE_BASED_ACCESS}`,
      `${AI}/${ROUTES.AI_MCP}`,
      `/${ROUTES.AGENTS}`,
      `${ADMIN}/${ROUTES.USERS}`,
      `${ADMIN}/${ROUTES.ADMINS}`,
      `${SECURITY}/${ROUTES.AUTHENTICATION}`,
      `${SECURITY}/${ROUTES.AAUTH}`,
      `${SECURITY}/${ROUTES.DECIDERS}`,
    ],
  },
  {
    id: 'limits',
    path: SECURITY,
    route: ROUTES.API_SECURITY,
    pages: [
      `${SECURITY}/${ROUTES.RATE_LIMITING}`,
      `${CONFIG}/${ROUTES.CORS}`,
      `${AI}/${ROUTES.AI_BUDGETS}`,
    ],
  },
  {
    id: 'happens',
    path: `/${ROUTES.EVERYTHING}/what-happens`,
    route: ROUTES.EVERYTHING,
    pages: [
      `/${ROUTES.ALERTS}`,
      `${SECURITY}/${ROUTES.COMPLIANCE}`,
      `${ADMIN}/${ROUTES.SCHEMA_CONTRACTS}`,
      `${AI}/${ROUTES.AI_CHAT_UI}`,
      `${AI}/${ROUTES.AI_USAGE}`,
      `${SYSTEM}/${ROUTES.FILE_LOGS}`,
      `${SYSTEM}/${ROUTES.REPORTING}`,
      `${SYSTEM}/${ROUTES.SCHEDULER}`,
      `${SYSTEM}/${ROUTES.LOGS}`,
    ],
  },
  {
    id: 'server',
    path: SYSTEM,
    route: ROUTES.SYSTEM_SETTINGS,
    pages: [
      `${SYSTEM}/${ROUTES.HEALTH}`,
      `${CONFIG}/${ROUTES.SERVER_SETTINGS}`,
      `${CONFIG}/${ROUTES.EMAIL_TEMPLATES}`,
      `${CONFIG}/${ROUTES.CACHE}`,
      `${CONFIG}/${ROUTES.GLOBAL_LOOKUP_KEYS}`,
      `${CONFIG}/${ROUTES.SYSTEM_INFO}`,
      `${CONFIG}/${ROUTES.CONFIG_PACKAGE}`,
      `${SYSTEM}/${ROUTES.DF_PLATFORM_APIS}`,
      `${CONFIG}/${ROUTES.INTERCOM}`,
    ],
  },
];

/** Overview pages of before, and the group that Everything shows there. */
export const OLD_OVERVIEWS: ReadonlyArray<[path: string, group: GroupId]> = [
  [APIS, 'data'],
  [SECURITY, 'limits'],
  [SYSTEM, 'server'],
  [ADMIN, 'callers'],
  [AI, 'callers'],
  [`${AI}/${ROUTES.AI_SETUP}`, 'callers'],
];

const MCP = `${AI}/${ROUTES.AI_MCP}`;
const AGENTS = `/${ROUTES.AGENTS}`;
const FIRST = [`/${ROUTES.HOME}`, `/${ROUTES.ACTIVITY}`];
/** Addresses that only group others. */
const PARENTS = new Set([...SECTIONS.map(({ path }) => path), CONFIG, AI]);

/** Second addresses of a page that is listed under its own. */
const ALIASES = new Set([
  `/${ROUTES.API_BUILDER}`,
  `${SECURITY}/${ROUTES.ROLE_BASED_ACCESS}`,
  `${SECURITY}/${ROUTES.API_KEYS}`,
  `${ADMIN}/${ROUTES.LOGS}`,
]);

/**
 * The route table in the groups of Everything. Takes the entries this person may
 * see and only moves them, so nobody gains or loses a page. A page no group
 * names stays in the group of its address.
 */
export function navSections(nav: readonly Nav[]): Nav[] {
  const pages = new Map<string, Nav>();
  const collect = (entries: readonly Nav[]): void => {
    for (const entry of entries) {
      if (ALIASES.has(entry.path)) continue;
      if (PARENTS.has(entry.path)) {
        collect(entry.subRoutes ?? []);
      } else {
        pages.set(entry.path, entry);
      }
    }
  };
  collect(nav);
  // One list of agents and servers, for everybody who may open it.
  const servers = pages.get(MCP);
  if (servers && pages.delete(AGENTS)) {
    pages.set(MCP, { ...servers, linkPath: AGENTS });
  }

  const take = (path: string): Nav[] => {
    const page = pages.get(path);
    pages.delete(path);
    return page ? [page] : [];
  };
  const first = FIRST.flatMap(take);
  const listed = SECTIONS.map(({ path, route, pages: paths }) => ({
    path,
    route,
    subRoutes: paths.flatMap(take),
  }));
  for (const section of listed) {
    const rest = [...pages.keys()].filter(p =>
      p.startsWith(`${section.path}/`)
    );
    section.subRoutes.push(...rest.flatMap(take));
  }
  return [
    ...first,
    ...listed.filter(section => section.subRoutes.length),
    ...pages.values(),
  ];
}

/** The page of an entry, or one below its own address. */
export const isOn = (url: string, { path, linkPath }: Nav): boolean =>
  isWithin(url, path) || (!!linkPath && isWithin(url, linkPath));

export function isWithin(url: string, path: string): boolean {
  // On a segment boundary: /schema is not the parent of /schema-contracts.
  return url === path || url.startsWith(`${path}/`);
}

/** Every page in the list, without the sections. */
export function navPages(nav: readonly Nav[]): Nav[] {
  return nav.flatMap(entry => {
    const inner = navPages(entry.subRoutes ?? []);
    return SECTIONS.some(s => s.path === entry.path)
      ? inner
      : [entry, ...inner];
  });
}
