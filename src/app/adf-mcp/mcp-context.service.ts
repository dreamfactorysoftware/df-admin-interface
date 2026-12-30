/**
 * Everything the pages of one MCP server need to say what a client can do:
 * its roles and their keys, the tables behind its APIs and where personal
 * data sits. Read once per server and shared by the tabs.
 */
import { Injectable, inject } from '@angular/core';
import {
  Observable,
  catchError,
  forkJoin,
  map,
  of,
  shareReplay,
  switchMap,
} from 'rxjs';
import {
  DfRealValuesService,
  RealValues,
  Who,
  callerOf,
  maskedFor,
} from 'src/app/shared/access/df-real-values.service';
import { AccessRow } from 'src/app/shared/access/access-rule';
import { Caller } from 'src/app/shared/access/access.types';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { looksPersonal } from 'src/app/shared/access/personal-data';
import { McpAgentApiService } from './mcp-agent-api.service';
import {
  DfMcpAccessApiService,
  EndingKeys,
  McpAccess,
  McpRole,
} from './mcp-access-api.service';
import { McpBackendService } from './mcp-effective';
import { specsFor } from './mcp-access';
import {
  ADMIN_ROWS,
  AgentReach,
  adminSentence,
  reachOf,
  toAccessRows,
} from './mcp-reach';
import { McpPaidService } from './mcp-paid.service';
import { McpEditorStore } from './mcp-store';

/** Somebody a client can connect as. */
export interface Identity {
  id: string;
  roleId: number | null;
  /** The role; "An administrator" for the one without. */
  name: string;
  keyId: number | null;
  keyName: string;
  apiKey: string;
  /** The key is there and stopped: `apiKey` is empty then. */
  stopped?: boolean;
  /** When the key ends by itself; missing: it does not. */
  ends?: Date;
  rows: AccessRow[];
}

export const ADMIN_IDENTITY: Identity = {
  id: 'admin',
  roleId: null,
  name: 'An administrator',
  keyId: null,
  keyName: '',
  apiKey: '',
  rows: ADMIN_ROWS,
};

/** Somebody who comes in through this server, as the list of callers has them. */
export function whoFor(
  serverId: number,
  { roleId, keyId }: Pick<Identity, 'roleId' | 'keyId'>
): Who {
  if (roleId === null) return { admin: null, ai: true };
  return {
    agent: `mcp:${serverId}:${keyId ? `key:${keyId}` : `role:${roleId}`}`,
  };
}

/** Whether they get personal data masked; null when not known. */
export function maskedThrough(
  values: RealValues | null,
  serverId: number,
  identity: Pick<Identity, 'roleId' | 'keyId'>
): boolean | null {
  const who = whoFor(serverId, identity);
  const { roleId } = identity;
  return maskedFor(
    values,
    values && roleId !== null && !callerOf(values, who)
      ? { role: roleId, ai: true }
      : who
  );
}

/** What of it goes out as it is stored, for somebody whose single columns
 *  differ; null for everybody else. */
export function realThrough(
  values: RealValues | null,
  serverId: number,
  identity: Pick<Identity, 'roleId' | 'keyId'>,
  personal: PersonalTable[]
): PersonalTable[] | null {
  const caller = values && callerOf(values, whoFor(serverId, identity));
  if (!caller?.exceptions?.length) return null;
  return personal
    .map(({ api, table, columns }) => ({
      api,
      table,
      columns: columns.filter(name =>
        caller.reads.some(
          read =>
            read.service === api &&
            read.table === table &&
            read.columns.some(c => c.name === name && c.gets === 'real')
        )
      ),
    }))
    .filter(({ columns }) => columns.length);
}

/** Where personal data was found, or is likely by name. */
export interface PersonalTable {
  api: string;
  table: string;
  columns: string[];
}

export interface McpContext {
  /** Null when the list of keys could not be read. */
  callers: Caller[] | null;
  access: McpAccess | null;
  /** Those that may connect, the ones with a key first. */
  identities: Identity[];
  tables: Map<string, string[] | null>;
  /** APIs whose tables nobody has listed, as asking them can cost money. */
  unasked?: string[];
  personal: PersonalTable[];
  /** Null when not known. */
  values: RealValues | null;
}

/** The APIs behind the saved server. */
export function savedApis(store: McpEditorStore): McpBackendService[] {
  return store.savedCfg.exposedServices
    .map(name => store.backendServices.find(s => s.name === name))
    .filter((s): s is McpBackendService => !!s && s.active);
}

/** What the saved server gives an administrator who signs in. */
export const adminReach = (
  store: McpEditorStore,
  { tables, unasked }: Pick<McpContext, 'tables' | 'unasked'>
): AgentReach =>
  reachOf(store.savedCfg, savedApis(store), ADMIN_ROWS, tables, unasked);

/** They get personal data as it is stored, and there is some. */
export const adminGetsReal = (
  store: McpEditorStore,
  context: Pick<McpContext, 'tables' | 'unasked' | 'values' | 'personal'>
): boolean =>
  maskedThrough(context.values, store.service.id, ADMIN_IDENTITY) === false &&
  personalIn(adminReach(store, context), context.personal).length > 0;

export const adminText = (
  store: McpEditorStore,
  context: Pick<McpContext, 'tables' | 'unasked' | 'values' | 'personal'>
): string =>
  adminSentence(adminReach(store, context), {
    real: adminGetsReal(store, context),
    choice: !!store.roleChoice,
  });

export function identitiesOf(
  serverId: number,
  requireRole: boolean,
  roles: McpRole[],
  callers: Caller[],
  names: ReadonlyMap<number, string>,
  ending: EndingKeys = new Map()
): Identity[] {
  const out: Identity[] = [];
  const sentAs = ({ agentId, name }: Caller) =>
    agentId === undefined ? name : `agent:${agentId}`;
  const endOf = (key: string) => {
    const ends = ending.get(key)?.ends;
    return ends ? { ends } : {};
  };
  for (const role of roles) {
    if (role.isActive === false) continue;
    const granted = specsFor(role.rows, [serverId])[serverId].level !== 'none';
    if (requireRole && !granted) continue;
    const rows = toAccessRows(role.rows, names);
    const keys = callers.filter(
      c => c.roleId === role.id && c.active && !!c.apiKey
    );
    for (const key of keys) {
      out.push({
        id: `key-${key.keyId}`,
        roleId: role.id,
        name: role.name,
        keyId: key.keyId,
        keyName: ending.get(sentAs(key))?.name ?? key.name,
        apiKey: key.apiKey,
        ...endOf(sentAs(key)),
        rows,
      });
    }
    const stopped = keys.length
      ? []
      : callers.filter(c => c.roleId === role.id && !c.active);
    for (const key of stopped) {
      out.push({
        id: `key-${key.keyId}`,
        roleId: role.id,
        name: role.name,
        keyId: key.keyId,
        keyName: ending.get(sentAs(key))?.name ?? key.name,
        apiKey: '',
        stopped: true,
        rows,
      });
    }
    if (!keys.length && !stopped.length) {
      out.push({
        id: `role-${role.id}`,
        roleId: role.id,
        name: role.name,
        keyId: null,
        keyName: '',
        apiKey: '',
        rows,
      });
    }
  }
  return out.sort(
    (a, b) =>
      Number(!!b.apiKey) - Number(!!a.apiKey) ||
      Number(!!b.stopped) - Number(!!a.stopped) ||
      a.name.localeCompare(b.name)
  );
}

export function identityLabel(who: Identity): string {
  const name =
    who.keyName && who.keyName !== who.name
      ? `${who.keyName}, as ${who.name}`
      : who.name;
  return who.stopped ? `${name} (stopped)` : name;
}

/** Tables with personal data that this reach opens for reading. */
export function personalIn(
  reach: AgentReach,
  personal: PersonalTable[]
): PersonalTable[] {
  return personal.filter(p =>
    reach.apis.some(api => api.name === p.api && api.reads.includes(p.table))
  );
}

@Injectable({ providedIn: 'root' })
export class McpContextService {
  private api = inject(McpAgentApiService);
  private accessApi = inject(DfMcpAccessApiService);
  private callers = inject(DfCallersService);
  private values = inject(DfRealValuesService);
  private paid = inject(McpPaidService);
  private cache = new WeakMap<
    McpEditorStore,
    { key: string; context$: Observable<McpContext> }
  >();

  /** Ask once the services are loaded. `fresh` after access has changed. */
  load(store: McpEditorStore, fresh = false): Observable<McpContext> {
    const apis = savedApis(store);
    const key = JSON.stringify([
      apis.map(a => a.name),
      store.savedCfg.requireRoleAccess,
    ]);
    const known = this.cache.get(store);
    if (!fresh && known?.key === key) return known.context$;
    const context$ = this.paid.whenKnown().pipe(
      switchMap(() => this.read(store, apis, fresh)),
      shareReplay(1)
    );
    this.cache.set(store, { key, context$ });
    return context$;
  }

  /** API name -> its tables. One that sends a bill for each use is not asked
   *  before somebody has agreed: only a list the server keeps is shown. */
  tables(apis: McpBackendService[]): Observable<Map<string, string[] | null>> {
    return this.paid.whenKnown().pipe(
      switchMap(() => {
        const dbs = apis.filter(({ kind }) => kind === 'db');
        const paid = dbs.filter(api => this.paid.asksFirst(api));
        const free = dbs.filter(api => !paid.includes(api));
        return forkJoin([
          this.api.tables(free.map(({ name }) => name)),
          ...paid.map(({ name }) =>
            this.paid
              .keptTables(name)
              .pipe(map(list => new Map([[name, list]])))
          ),
        ]);
      }),
      map(found => new Map(found.flatMap(part => [...part])))
    );
  }

  /** Tables with personal data of these APIs. */
  personal(apis: McpBackendService[]): Observable<PersonalTable[]> {
    return this.api
      .personal(apis.filter(a => a.kind === 'db').map(a => a.name))
      .pipe(
        map(found =>
          [...found].flatMap(([api, tables]) =>
            [...tables]
              .filter(([, columns]) => columns.length)
              .map(([table, columns]) => ({ api, table, columns }))
          )
        )
      );
  }

  /** Those that end by themselves are only looked up where there are some. */
  private keys(
    fresh: boolean
  ): Observable<{ callers: Caller[] | null; ending: EndingKeys }> {
    return this.callers.all(fresh).pipe(
      switchMap(callers =>
        (callers.some(({ agentId }) => agentId !== undefined)
          ? this.accessApi.endingKeys()
          : of<EndingKeys>(new Map())
        ).pipe(map(ending => ({ callers, ending })))
      ),
      catchError(() => of({ callers: null, ending: new Map() }))
    );
  }

  private read(
    store: McpEditorStore,
    apis: McpBackendService[],
    fresh: boolean
  ): Observable<McpContext> {
    const names = new Map(
      store.backendServices
        .filter(s => s.id != null)
        .map(s => [s.id as number, s.name])
    );
    return forkJoin({
      keys: this.keys(fresh),
      access: this.accessApi.access(store.service),
      roles: this.accessApi.roles(),
      tables: this.tables(apis),
      personal: this.personal(apis),
      values: this.values.read(fresh),
    }).pipe(
      map(
        ({
          keys: { callers, ending },
          access,
          roles,
          tables,
          personal,
          values,
        }) => ({
          callers,
          access,
          identities: identitiesOf(
            store.service.id,
            store.savedCfg.requireRoleAccess,
            roles,
            callers ?? [],
            names,
            ending
          ),
          tables,
          unasked: apis
            .filter(
              api =>
                api.kind === 'db' &&
                !tables.get(api.name) &&
                this.paid.asksFirst(api)
            )
            .map(({ name }) => name),
          // Nothing scanned: a name such as "patients_ssn" still says enough.
          personal: personal.length
            ? personal
            : [...tables].flatMap(([api, list]) =>
                (list ?? [])
                  .filter(looksPersonal)
                  .map(table => ({ api, table, columns: [] }))
              ),
          values,
        })
      )
    );
  }
}
