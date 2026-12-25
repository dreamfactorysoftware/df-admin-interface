import { Nav } from '../../types/nav';
import { ROUTES } from '../../types/routes';

const APIS = `/${ROUTES.API_CONNECTIONS}`;
const SECURITY = `/${ROUTES.API_SECURITY}`;
const SYSTEM = `/${ROUTES.SYSTEM_SETTINGS}`;
const CONFIG = `${SYSTEM}/${ROUTES.CONFIG}`;
const ADMIN = `/${ROUTES.ADMIN_SETTINGS}`;
const AI = `/${ROUTES.AI}`;

/** The sections, by the address of their overview, and what each one lists.
 *  Addresses say where a page was first built, not where it belongs. */
export const SECTIONS: ReadonlyArray<{
  path: string;
  route: ROUTES;
  pages: readonly string[];
}> = [
  {
    path: APIS,
    route: ROUTES.API_CONNECTIONS,
    pages: [
      `${APIS}/${ROUTES.API_TYPES}`,
      `${APIS}/${ROUTES.API_DOCS}`,
      `${APIS}/${ROUTES.DATA_EXPLORER}`,
      `${ADMIN}/${ROUTES.SCHEMA}`,
      `${APIS}/${ROUTES.EVENT_SCRIPTS}`,
      `${ADMIN}/${ROUTES.FILES}`,
    ],
  },
  {
    path: ADMIN,
    route: ROUTES.ADMIN_SETTINGS,
    pages: [
      `${APIS}/${ROUTES.API_KEYS}`,
      `${APIS}/${ROUTES.ROLE_BASED_ACCESS}`,
      `${ADMIN}/${ROUTES.USERS}`,
      `${ADMIN}/${ROUTES.ADMINS}`,
      `${SECURITY}/${ROUTES.AUTHENTICATION}`,
      `${SECURITY}/${ROUTES.AAUTH}`,
      `${CONFIG}/${ROUTES.CORS}`,
    ],
  },
  {
    path: SECURITY,
    route: ROUTES.API_SECURITY,
    pages: [
      `${SECURITY}/${ROUTES.DATA_MASKING}`,
      `${SECURITY}/${ROUTES.COMPLIANCE}`,
      `${SECURITY}/${ROUTES.RATE_LIMITING}`,
      `${ADMIN}/${ROUTES.SCHEMA_CONTRACTS}`,
    ],
  },
  {
    path: AI,
    route: ROUTES.AI,
    pages: [
      `${AI}/${ROUTES.AI_MCP}`,
      `/${ROUTES.AGENTS}`,
      `${AI}/${ROUTES.AI_CONNECTIONS}`,
      `${AI}/${ROUTES.AI_SEMANTIC_CATALOG}`,
      `${AI}/${ROUTES.AI_CHAT_UI}`,
      `${AI}/${ROUTES.AI_CHAT_SERVICES}`,
      `${AI}/${ROUTES.AI_USAGE}`,
      `${AI}/${ROUTES.AI_BUDGETS}`,
    ],
  },
  {
    path: SYSTEM,
    route: ROUTES.SYSTEM_SETTINGS,
    pages: [
      `${CONFIG}/${ROUTES.SYSTEM_INFO}`,
      `${CONFIG}/${ROUTES.SERVER_SETTINGS}`,
      `/${ROUTES.ALERTS}`,
      `${SYSTEM}/${ROUTES.FILE_LOGS}`,
      `${SYSTEM}/${ROUTES.REPORTING}`,
      `${SYSTEM}/${ROUTES.LOGS}`,
      `${SYSTEM}/${ROUTES.SCHEDULER}`,
      `${CONFIG}/${ROUTES.CACHE}`,
      `${CONFIG}/${ROUTES.EMAIL_TEMPLATES}`,
      `${CONFIG}/${ROUTES.GLOBAL_LOOKUP_KEYS}`,
      `${CONFIG}/${ROUTES.CONFIG_PACKAGE}`,
      `${SYSTEM}/${ROUTES.DF_PLATFORM_APIS}`,
      `${CONFIG}/${ROUTES.INTERCOM}`,
    ],
  },
];

const FIRST = [`/${ROUTES.HOME}`, `/${ROUTES.ACTIVITY}`];

/** Second addresses of a page that is listed under its own. */
const ALIASES = new Set([
  `/${ROUTES.API_BUILDER}`,
  `${SECURITY}/${ROUTES.ROLE_BASED_ACCESS}`,
  `${SECURITY}/${ROUTES.API_KEYS}`,
  `${ADMIN}/${ROUTES.LOGS}`,
]);

/**
 * The route table as the sidebar lists it. Takes the entries this person may
 * see and only moves them, so nobody gains or loses a page. A page no section
 * names stays in the section of its address.
 */
export function navSections(nav: readonly Nav[]): Nav[] {
  const pages = new Map<string, Nav>();
  const collect = (entries: readonly Nav[]): void => {
    for (const entry of entries) {
      if (ALIASES.has(entry.path)) continue;
      const groups =
        SECTIONS.some(s => s.path === entry.path) || entry.path === CONFIG;
      if (groups) {
        collect(entry.subRoutes ?? []);
      } else {
        pages.set(entry.path, entry);
      }
    }
  };
  collect(nav);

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
