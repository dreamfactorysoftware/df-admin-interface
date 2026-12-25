import { ApiRow, SetupLink } from 'src/app/shared/setup/setup.types';

/** One link in the table: the words, and the place where it is changed. */
export interface HomeCell {
  key?: string;
  params?: Record<string, unknown>;
  /** A name, shown as it is. */
  text?: string;
  link?: SetupLink;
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
        ? { path: `/api-security/rate-limiting/${more.length ? '' : first.id}` }
        : ports.limit.link;
      if (!first) return { key: 'home.none', none: true, link };
      const period = first.period || 'minute';
      return more.length || !first.rate || !PERIODS.includes(`${period}`)
        ? { key: 'home.limits', params: { n: row.limits.length }, link }
        : { key: `home.per.${period}`, params: { n: first.rate }, link };
    }
    case 'agents':
      if (!row.agents.length) {
        return { key: 'home.none', none: true, link: ports.mcp.link };
      }
      return row.agents.length === 1
        ? {
            text: row.agents[0].name,
            link: { path: `/ai/mcp/${row.agents[0].id}` },
          }
        : {
            key: 'home.servers',
            params: { n: row.agents.length },
            link: { path: '/ai/mcp' },
          };
    case 'personal': {
      // A script or a remote service has no columns to look at.
      if (!personal) return {};
      const link = ports.mask.link;
      if (!personal.scanned)
        return { key: 'home.notScanned', none: true, link };
      if (personal.columns) {
        return personal.masked
          ? { ...counted('home.masked', personal.columns), link }
          : {
              ...counted('home.unmasked', personal.columns),
              needs: personal.readable > 0 && row.steps.mask === 'open',
              link,
            };
      }
      return personal.review
        ? {
            ...counted('home.toCheck', personal.review),
            link: { ...link, query: { ...link.query, filter: 'review' } },
          }
        : { key: 'home.noneFound', none: true, link };
    }
  }
}
