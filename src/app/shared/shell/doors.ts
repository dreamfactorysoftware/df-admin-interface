import { Injectable } from '@angular/core';
import type { ConnectionParts } from 'src/app/adf-services/df-service-details/connection-string';
import type { NetworkAsked } from 'src/app/adf-draft/line/read-network';
import { ROUTES } from '../types/routes';

/** An address with its parameters, for `routerLink` and `Router.navigate`. */
export interface Door {
  path: string;
  query?: Record<string, string>;
}

const HOME = `/${ROUTES.HOME}`;

function door(
  path: string,
  query: Record<string, string | null | undefined> = {}
): Door {
  const known = Object.entries(query).filter(
    (entry): entry is [string, string] => !!entry[1]
  );
  return known.length ? { path, query: Object.fromEntries(known) } : { path };
}

/** What a rule is about; names as in the address of the API, ids as the server
 *  gives them (`key:12`, `role:4`). */
export interface Place {
  caller?: string | null;
  api?: string | null;
  table?: string | null;
}

/** The table of rules, at a place or narrowed. */
export const rulesDoor = (
  place: Place & { only?: 'personal' | 'broken' | null } = {}
): Door => door(HOME, { ...place });

/** What one caller gets of each column of a table, opened on Rules. */
export const columnsDoor = ({ caller, api, table }: Place): Door =>
  door(HOME, { caller, api, columns: table });

/** A rule before it is saved. Text that was pasted goes through `HandedOver`,
 *  never into an address. */
export const draftDoor = (
  from: Place & {
    kind?: 'key' | 'agent' | 'api' | null;
    like?: string | null;
    from?: 'request' | null;
    /** Takes reading of the table back from the caller instead. */
    take?: 'read' | null;
  } = {}
): Door => door(`${HOME}/${ROUTES.DRAFT}`, { ...from });

export const liveDoor = (keyId: number): Door =>
  door(`${HOME}/${ROUTES.LIVE}/${keyId}`);

/** What was said of a draft when it was made live. */
export const sheetDoor = (change: string): Door =>
  door(`${HOME}/${ROUTES.LIVE}/sheet/${change}`);

/** Without a key: the page asks which one. */
export const stopDoor = (keyId?: number): Door =>
  door(`${HOME}/${ROUTES.STOP}${keyId === undefined ? '' : `/${keyId}`}`);

export const reasonDoor = (place: Place): Door =>
  door(`${HOME}/${ROUTES.REASON}`, { ...place });

export const showDoor = (place: Place = {}): Door =>
  door(`${HOME}/${ROUTES.SHOW}`, { ...place });

/** People who sign in with an account of their company, and their groups. */
export const signOnDoor = (): Door =>
  door(`/${ROUTES.API_SECURITY}/${ROUTES.AUTHENTICATION}`);

/** The form for an API of another server; what is known of it goes through
 *  `HandedOver`. */
export const networkDoor = (type?: string): Door =>
  door(
    `/${ROUTES.API_CONNECTIONS}/${ROUTES.API_TYPES}/${ROUTES.NETWORK}/${ROUTES.CREATE}`,
    { type }
  );

export const decidersDoor = (): Door =>
  door(`/${ROUTES.API_SECURITY}/${ROUTES.DECIDERS}`);

/** How the server and its APIs are. `now`: checks them at once. */
export const healthDoor = (now = false): Door =>
  door(`/${ROUTES.SYSTEM_SETTINGS}/${ROUTES.HEALTH}`, {
    check: now ? '1' : null,
  });

export const everythingDoor = (find?: string): Door =>
  door(`/${ROUTES.EVERYTHING}`, { find });

export const callsDoor = (query: Record<string, string> = {}): Door =>
  door(`/${ROUTES.ACTIVITY}`, query);

export const changesDoor = (query: Record<string, string> = {}): Door =>
  door(`/${ROUTES.ACTIVITY}`, { ...query, view: 'changes' });

/** The record behind a caller: its key, its agent, its person. */
export function callerDoor(caller: string): Door | null {
  const [kind, id] = caller.split(':');
  const pages: Record<string, string> = {
    key: `/${ROUTES.API_CONNECTIONS}/${ROUTES.API_KEYS}`,
    agent: `/${ROUTES.AI}/${ROUTES.AI_MCP}`,
    chat: `/${ROUTES.AI}/${ROUTES.AI_CHAT_SERVICES}`,
    person: `/${ROUTES.ADMIN_SETTINGS}/${ROUTES.USERS}`,
    role: `/${ROUTES.API_CONNECTIONS}/${ROUTES.ROLE_BASED_ACCESS}`,
  };
  return pages[kind] && id ? door(`${pages[kind]}/${id}`) : null;
}

/** What a page hands to the next one and no address may hold: a pasted ticket,
 *  a connection string, a key that was just made. */
export interface Handed {
  /** The text of the line, as it was pasted. */
  request: string;
  /** Of a new key, by its number. */
  key: { id: number; value: string };
  /** What was understood of a connection, for the form with every field. */
  connection: ConnectionParts;
  /** Another server that somebody wants to call from here. */
  network: NetworkAsked;
}

/** Read once, and gone after a reload. */
@Injectable({ providedIn: 'root' })
export class HandedOver {
  private held: Partial<Handed> = {};

  give<K extends keyof Handed>(kind: K, value: Handed[K]): void {
    this.held[kind] = value;
  }

  take<K extends keyof Handed>(kind: K): Handed[K] | null {
    const value = this.held[kind];
    delete this.held[kind];
    return value ?? null;
  }
}
