import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { BASE_URL } from 'src/app/shared/constants/urls';
import { silent } from 'src/app/shared/utilities/http-contexts';
import { getAllRecords } from 'src/app/shared/utilities/all-records';
import { ArtifactKeyOption } from 'src/app/shared/components/df-artifact-card/df-artifact-card.component';

/** What the sample call needs. `keys` starts with the narrowest one; each
 *  names a table its role may read. */
export interface ArtifactResolution {
  apiKey: string;
  sampleTable: string;
  keys: ArtifactKeyOption[];
  /** The database answered, and has no table yet. */
  noTables?: boolean;
}

interface ArtifactCandidate {
  label: string;
  apiKey: string;
  tables: string[];
  grantsAll: boolean;
  // True when the key's role grants any write verb (POST/PUT/PATCH/DELETE) on
  // this service. Used only to prefer a read-only key as the default curl.
  writeCapable: boolean;
}

/**
 * Finds a key and a table that belong together for the sample call
 * (`df-artifact-card`), from the roles and the schema alone. It never calls the
 * API with someone's key: that would count as their first call.
 */
@Injectable({ providedIn: 'root' })
export class DfArtifactResolverService {
  private http = inject(HttpClient);

  /**
   * @param serviceId   numeric service id
   * @param serviceName service name (path segment for the base URL)
   * @param fallbackTable shown when the service has no table to name
   */
  async resolveWorkingKeyAndTable(
    serviceId: number,
    serviceName: string,
    fallbackTable = 'your_table'
  ): Promise<ArtifactResolution> {
    const none: ArtifactResolution = {
      apiKey: '',
      sampleTable: fallbackTable,
      keys: [],
    };
    if (!serviceName || typeof serviceId !== 'number') return none;
    try {
      const found = await this.introspectTables(serviceName);
      const tables = found ?? [];
      if (found && !found.length) none.noTables = true;
      none.sampleTable = tables[0] ?? fallbackTable;
      // Read-only before write-capable, one table before all tables.
      const score = (c: ArtifactCandidate) =>
        (c.writeCapable ? 2 : 0) + (c.grantsAll ? 1 : 0);
      const keys = (await this.resolveCandidates(serviceId))
        .sort((a, b) => score(a) - score(b))
        .flatMap(({ label, apiKey, grantsAll, tables: granted }) => {
          const table = grantsAll
            ? tables[0]
            : tables.find(t => granted.includes(t));
          // Without any table the key is still the right one.
          return table || !tables.length ? [{ label, apiKey, table }] : [];
        });
      return keys.length
        ? {
            ...none,
            apiKey: keys[0].apiKey,
            sampleTable: keys[0].table ?? fallbackTable,
            keys,
          }
        : none;
    } catch {
      return none;
    }
  }

  // Roles that can reach this service, resolved to their apps' keys plus the
  // GET-granted table names parsed from each role's service access (grantsAll
  // when the role grants _table/* or *; on all services only * counts). Own two-step query because
  // ApiKeysService drops the access components this needs.
  private async resolveCandidates(
    serviceId: number
  ): Promise<ArtifactCandidate[]> {
    const roles = await firstValueFrom(
      getAllRecords<any>(
        this.http,
        `${BASE_URL}/system/role`,
        { related: 'role_service_access_by_role_id' },
        silent()
      )
    );
    const perRole = new Map<
      number,
      { tables: string[]; grantsAll: boolean; writeCapable: boolean }
    >();
    for (const role of roles) {
      if (role?.isActive === false) {
        continue;
      }
      let grantsAll = false;
      let writeCapable = false;
      const tables: string[] = [];
      for (const a of role?.roleServiceAccessByRoleId ?? []) {
        const comp: string = a?.component ?? '';
        // Without a service_id the grant is for all services, and there the
        // server knows only `*`.
        if (a?.serviceId ? a.serviceId !== serviceId : comp !== '*') {
          continue;
        }
        const verbMask = a?.verbMask ?? 0;
        // POST/PUT/PATCH/DELETE bits (2|4|8|16 = 30): the key can mutate data,
        // so it's a poorer least-privilege default than a GET-only key.
        if ((verbMask & 30) !== 0) {
          writeCapable = true;
        }
        // Read-scope resolution below needs the GET bit.
        if ((verbMask & 1) === 0) {
          continue;
        }
        if (comp === '*' || comp === '_table/*') {
          grantsAll = true;
        } else if (comp.startsWith('_table/')) {
          const t = comp
            .slice('_table/'.length)
            .replace(/\/\*$/, '')
            .replace(/\/$/, '');
          if (t && t !== '*') {
            tables.push(t);
          }
        }
      }
      if (grantsAll || tables.length) {
        perRole.set(role.id, { tables, grantsAll, writeCapable });
      }
    }
    if (!perRole.size) {
      return [];
    }
    // All apps in one paged GET, matched to the roles above. One request per
    // role meant hundreds of parallel requests on instances with many roles,
    // which ran MySQL out of connections.
    const apps = await firstValueFrom(
      getAllRecords<any>(
        this.http,
        `${BASE_URL}/system/app`,
        { fields: 'name,api_key,role_id,is_active' },
        silent()
      )
    ).catch(() => []);
    const appsByRole = new Map<number, typeof apps>();
    for (const app of apps) {
      if (app?.roleId == null) {
        continue;
      }
      const roleApps = appsByRole.get(app.roleId) ?? [];
      roleApps.push(app);
      appsByRole.set(app.roleId, roleApps);
    }
    const out: ArtifactCandidate[] = [];
    perRole.forEach((grant, roleId) => {
      for (const app of appsByRole.get(roleId) ?? []) {
        if (app?.isActive === false || !app?.apiKey) {
          continue;
        }
        out.push({
          label: app.name || 'API key',
          apiKey: app.apiKey,
          tables: grant.tables,
          grantsAll: grant.grantsAll,
          writeCapable: grant.writeCapable,
        });
      }
    });
    return out;
  }

  // Table names for the service (admin session lists them even when a scoped
  // key cannot). Null on failure; the card keeps its placeholder table.
  private async introspectTables(name: string): Promise<string[] | null> {
    try {
      const res = await firstValueFrom(
        this.http.get<any>(`${BASE_URL}/${name}/_table`, { context: silent() })
      );
      return (res?.resource ?? [])
        .map((t: any) => (typeof t === 'string' ? t : t?.name))
        .filter((t: any): t is string => !!t);
    } catch {
      return null;
    }
  }
}
