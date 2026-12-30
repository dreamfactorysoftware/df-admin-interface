import { lineWords, stateLink } from 'src/app/shared/access/values-state';
import { onlyThese } from 'src/app/shared/setup/setup.logic';
import { ApiRow, SetupLink } from 'src/app/shared/setup/setup.types';

/** One link in the table: the words, and the place where it is changed. */
export interface HomeCell {
  key?: string;
  params?: Record<string, unknown>;
  /** A name, shown as it is. */
  text?: string;
  link?: SetupLink;
  /** Several names, each with its own page. */
  names?: Array<{ name: string; path: string }>;
  /** One quiet line under it. */
  also?: string;
  /** Nothing there yet, so quieter. */
  none?: boolean;
  /** Needs someone now. */
  needs?: boolean;
}

export type HomeColumn = 'who' | 'personal' | 'limit' | 'agents';

const PERIODS = ['minute', 'hour', 'day', '7-day', '30-day'];

const counted = (key: string, n: number): HomeCell => ({
  key: n === 1 ? `${key}One` : key,
  params: { n },
});

/** Somebody gets personal data as it is stored. */
export const needsMask = ({ personal, ports }: ApiRow): boolean =>
  !!personal?.readable && ports.mask.state === 'open';

/** The number leads to a list that can show exactly these; where no single
 *  list has them all, they are named. */
function agentsCell(agents: ApiRow['agents']): HomeCell {
  const [{ name, path }] = agents;
  // A server takes a key, and administrators who sign in.
  const also = agents.some(agent => agent.path.startsWith('/ai/mcp/'))
    ? { also: 'home.adminToo' }
    : {};
  if (agents.length === 1) return { text: name, link: { path }, ...also };
  const places = agents.map(({ path }) => /^(.+)\/(\d+)$/.exec(path));
  const list = places[0]?.[1];
  return list && places.every(place => place?.[1] === list)
    ? {
        key: 'home.agentCount',
        params: { n: agents.length },
        link: {
          path: list,
          query: onlyThese(places.map(place => ({ id: Number(place?.[2]) }))),
        },
        ...also,
      }
    : { names: agents, ...also };
}

export function homeCell(row: ApiRow, column: HomeColumn): HomeCell {
  const { ports, personal } = row;
  switch (column) {
    case 'who':
      if (!row.keys.length) {
        return {
          key: 'home.nobody',
          none: true,
          link: { path: row.link, query: { access: 1 } },
        };
      }
      return {
        ...(row.keys.length === 1
          ? { text: row.keys[0].name }
          : { key: 'home.keys', params: { n: row.keys.length } }),
        link: ports.key.link,
      };
    case 'limit': {
      const [first, ...more] = row.limits;
      const link = first?.id
        ? more.length
          ? {
              path: '/api-security/rate-limiting',
              // Exactly the limits that are counted.
              query: onlyThese(
                row.limits.flatMap(({ id }) => (id ? { id } : []))
              ),
            }
          : { path: `/api-security/rate-limiting/${first.id}` }
        : ports.limit.link;
      if (!first) return { key: 'home.none', none: true, link };
      const { limitedKeys: n, keys } = row;
      if (n !== undefined && n < keys.length) {
        return {
          key: 'home.limitedKeys',
          params: { n, of: keys.length },
          link,
        };
      }
      const period = first.period || 'minute';
      return more.length || !first.rate || !PERIODS.includes(`${period}`)
        ? { key: 'home.limits', params: { n: row.limits.length }, link }
        : { key: `home.per.${period}`, params: { n: first.rate }, link };
    }
    case 'agents':
      if (!row.agents.length) {
        return { key: 'home.none', none: true, link: ports.mcp.link };
      }
      return agentsCell(row.agents);
    case 'personal': {
      // A script or a remote service has no columns to look at.
      if (!personal) return {};
      const link = ports.mask.link;
      if (!personal.scanned)
        return { key: 'home.notScanned', none: true, link };
      const { columns, line } = personal;
      if (line.state !== 'none') {
        const real = line.state === 'real';
        return {
          ...lineWords(line),
          needs: needsMask(row),
          link:
            line.state === 'masked'
              ? link
              : stateLink(real ? 'real' : 'check', row.name),
        };
      }
      if (columns) return { ...counted('home.unread', columns), link };
      return personal.review
        ? {
            ...(personal.reviewCut
              ? { key: 'home.toCheckMany' }
              : counted('home.toCheck', personal.review)),
            link: { ...link, query: { ...link.query, filter: 'review' } },
          }
        : { key: 'home.noneFound', none: true, link };
    }
  }
}
