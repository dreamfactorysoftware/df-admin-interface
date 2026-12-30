import {
  AccessPatch,
  AccessSettings,
  GrantDuration,
} from '../adf-data-masking/data-masking.types';
import { MaskFormat, classDef } from '../adf-data-masking/data-masking.catalog';
import {
  CallerKind,
  NOTHING_MASKS,
  ReadColumn,
  RealValues,
  ValuesCaller,
  readersOf,
} from '../shared/access/real-values';
import { sideOf } from '../shared/access/values-state';
import type { ValuesDialogData } from '../shared/access/df-values-dialog.component';
import type { RehearsalRequest } from '../shared/rehearsal/rehearsal.types';
import { MaskingFacts } from '../adf-data-masking/masking-impact.service';
import {
  BaselineChange,
  BaselineControl,
  BaselineDetail,
} from './compliance.types';

/** Settings of the server itself: this interface cannot change them. */
const ON_SERVER = [
  'platform.https',
  'platform.session_ttl',
  'platform.debug',
  'platform.log_retention',
  'platform.request_log_retention',
  'platform.audit',
  'platform.root_admin',
];

export const isOnServer = (c: BaselineControl) => ON_SERVER.includes(c.id);

/** The checks a single setting puts right. */
export const OWN_FIX = [
  'access.ai',
  'access.admins_all',
  'access.grant_expiry',
  'access.roles_restricted',
  'masking.format',
];

/** They are set for later while new keys get real values. */
const AFTER_NEW_KEYS = [
  'masking.mode',
  'masking.format',
  'access.ai',
  'access.roles_restricted',
  'platform.root_admin',
];
export const ADMIN_CHECKS = ['access.admins_all', 'access.grant_expiry'];

const strict = ({ class: kind, gets, waits }: ReadColumn) =>
  gets === 'real' && !waits && (!kind || classDef(kind)?.tier === 'restricted');

/**
 * The question on Data masking that comes first for this check, where the
 * server sets values caller by caller. Null: its own setting is next, or the
 * check is about something else.
 */
export function firstQuestion(
  { id, code }: BaselineControl,
  values: RealValues | null | undefined
): ValuesDialogData | null {
  if (!values?.byColumn) return null;
  const real = values.callers.filter(c => sideOf(c) === 'real');
  const mask = (caller?: ValuesCaller): ValuesDialogData | null =>
    caller
      ? {
          caller: { kind: caller.kind, id: caller.id, name: caller.name },
          to: 'masked',
        }
      : null;
  // What is set for admins counts whatever new keys get.
  if (ADMIN_CHECKS.includes(id) && code !== 'too_long') {
    return mask(real.find(({ kind }) => kind === 'admins'));
  }
  if (AFTER_NEW_KEYS.includes(id) && values.newKeys === 'real') {
    const both =
      id === 'access.ai' && real.some(({ kind }) => kind === 'agent_as_admin');
    return { defaults: both ? 'both' : 'newKeys', to: 'masked' };
  }
  if (code !== 'some_columns') return null;
  if (id === 'access.ai') {
    return mask(real.find(({ kind }) => /^agent/.test(kind)));
  }
  return id === 'access.roles_restricted'
    ? mask(
        real.find(
          c =>
            c.roleId !== null &&
            c.reads.some(({ columns }) => columns.some(strict))
        )
      )
    : null;
}

/** What Apply sets, and nobody notices before new keys get masked values. */
const waitsForNewKeys = ({ id }: BaselineChange) =>
  /^(ai|admins_mode|role|format|grant)/.test(id);

/** The changes that count only once new keys get masked values. */
export const countLater = (
  changes: BaselineChange[],
  values: RealValues | null | undefined
): BaselineChange[] =>
  values?.byColumn && values.newKeys === 'real'
    ? changes.filter(waitsForNewKeys)
    : [];

/** What puts the setting of a fix back; null where that cannot be said. */
export function backTo(
  fix: CheckFix,
  access: AccessSettings | null
): AccessPatch | null {
  const patch = fix.access;
  if (!access || !patch || fix.masks?.length || patch.admins?.grants) {
    return null;
  }
  return {
    ...(patch.ai && { ai: access.ai }),
    ...(patch.admins && { admins: { mode: access.admins.mode } }),
    ...(patch.roles && {
      roles: patch.roles.flatMap(({ roleId }) =>
        access.roles
          .filter(r => r.roleId === roleId)
          .map(({ enabled, scope }) => ({ roleId, enabled, scope }))
      ),
    }),
  };
}

/** One setting, as the dialog says it and as it is sent. */
export interface CheckFix {
  /** Text key under compliance.fixDialog.change, with its values. */
  change: string;
  params: Record<string, unknown>;
  access?: AccessPatch;
  masks?: Array<{ class: string; format: MaskFormat }>;
  /** Who notices, by name. */
  affected: string[];
}

const names = (list: string[]) => [...new Set(list)];

/** The hours a grant may last, from "Admin grants expire within 8 hours". */
export function grantHours(title: string): number | null {
  const found = /(\d+)\s*hour/i.exec(title);
  return found ? +found[1] : null;
}

const DURATIONS: Array<[number, GrantDuration]> = [
  [24, '24h'],
  [8, '8h'],
  [1, '1h'],
];

/** "Date of birth: mask as Year only (now Token)." */
export function formatChange(
  text: string,
  formats: Record<string, string>
): MaskFormat | null {
  const label = /mask as (.+?) \(now /.exec(text)?.[1];
  const found = Object.entries(formats).find(([, name]) => name === label);
  return (found?.[0] as MaskFormat) ?? null;
}

/** The columns such a change of forms is about, as a rehearsal asks for them. */
export function columnsOf(
  { masks }: CheckFix,
  { all }: MaskingFacts
): NonNullable<RehearsalRequest['columns']> | null {
  const formats = new Map((masks ?? []).map(m => [m.class, m.format]));
  const columns = all.flatMap(
    ({ service, table, column, class: kind, ...c }) =>
      c.verdict !== 'clear' && kind && formats.has(kind)
        ? [{ service, table, column, class: kind, format: formats.get(kind) }]
        : []
  );
  return columns.length ? columns : null;
}

/** Everybody who gets the real value of such a column today, by name. */
const whoGets = (
  { values }: MaskingFacts,
  kinds: CallerKind[] | null,
  which: (column: ReadColumn, caller: ValuesCaller) => boolean = () => true
) =>
  (values ? readersOf(values) : [])
    .filter(
      caller =>
        (!kinds || kinds.includes(caller.kind)) &&
        caller.reads.some(({ columns }) =>
          columns.some(c => c.gets === 'real' && !c.waits && which(c, caller))
        )
    )
    .map(({ name }) => name);

/**
 * What puts this one check right and who notices, or null when no single
 * setting does.
 */
export function checkFix(
  c: BaselineControl,
  d: BaselineDetail,
  facts: MaskingFacts,
  formats: Record<string, string>,
  now = Date.now()
): CheckFix | null {
  const access: AccessSettings | null = facts.access;
  switch (c.id) {
    case 'access.ai':
      return {
        change: 'ai',
        params: {},
        access: { ai: 'masked' },
        affected: names(whoGets(facts, ['agent', 'agent_as_admin'])),
      };
    case 'access.admins_all':
      return {
        change: 'admins',
        params: {},
        access: { admins: { mode: 'selected' } },
        affected: names(whoGets(facts, ['admins'])),
      };
    case 'access.grant_expiry': {
      const hours = grantHours(c.title);
      if (!access || !hours) return null;
      const duration = DURATIONS.find(([h]) => h <= hours)?.[1];
      const limit = now + hours * 3_600_000;
      const long = access.admins.grants.filter(
        g => !g.expiresAt || Date.parse(g.expiresAt) > limit
      );
      if (!duration || !long.length) return null;
      return {
        change: 'grants',
        params: { hours: parseInt(duration, 10) },
        access: {
          admins: {
            grants: access.admins.grants.map(g =>
              long.includes(g)
                ? { adminId: g.adminId, duration }
                : { adminId: g.adminId }
            ),
          },
        },
        affected: long.map(g => g.name),
      };
    }
    case 'access.roles_restricted': {
      const wide = (access?.roles ?? []).filter(
        r => r.enabled && r.scope === 'all'
      );
      if (!wide.length) return null;
      const roles = wide.map(r => r.name);
      return {
        change: 'roles',
        params: { roles: roles.join(', ') },
        access: {
          roles: wide.map(r => ({
            roleId: r.roleId,
            enabled: true,
            scope: 'except_restricted' as const,
          })),
        },
        affected: names(
          whoGets(
            facts,
            null,
            (column, { role }) =>
              classDef(column.class)?.tier === 'restricted' &&
              !!role &&
              roles.includes(role)
          )
        ),
      };
    }
    case 'masking.format': {
      const masks: NonNullable<CheckFix['masks']> = [];
      const lines: string[] = [];
      for (const change of d.changes) {
        if (!change.id.startsWith('format:')) continue;
        const format = formatChange(change.text, formats);
        if (!format) return null;
        masks.push({ class: change.id.slice('format:'.length), format });
        lines.push(change.text);
      }
      if (!masks.length) return null;
      return {
        change: 'format',
        params: { lines: lines.join(' ') },
        masks,
        affected: names(
          readersOf(facts.values ?? NOTHING_MASKS)
            .filter(({ reads }) =>
              reads.some(({ columns }) =>
                columns.some(
                  c =>
                    c.gets === 'masked' && masks.some(m => m.class === c.class)
                )
              )
            )
            .map(({ name }) => name)
        ),
      };
    }
    default:
      return null;
  }
}
