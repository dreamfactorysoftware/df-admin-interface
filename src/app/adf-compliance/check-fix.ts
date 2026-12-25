import {
  AccessPatch,
  AccessSettings,
  GrantDuration,
} from '../adf-data-masking/data-masking.types';
import { MaskFormat } from '../adf-data-masking/data-masking.catalog';
import { PersonalColumn, SeenCaller } from '../adf-data-masking/masking-impact';
import { MaskingFacts } from '../adf-data-masking/masking-impact.service';
import { BaselineControl, BaselineDetail } from './compliance.types';

/** Settings of the server itself: this interface cannot change them. */
const ON_SERVER = [
  'platform.https',
  'platform.session_ttl',
  'platform.debug',
  'platform.log_retention',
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

const keysOf = (
  facts: MaskingFacts,
  which: (c: PersonalColumn, role: string | null) => boolean
) =>
  (facts.impact.callers ?? [])
    .filter(k => [...k.masked, ...k.real].some(c => which(c, k.roleName)))
    .map(k => k.name);

/**
 * What puts this one check right and who notices, or null when no single
 * setting does.
 */
export function checkFix(
  c: BaselineControl,
  d: BaselineDetail,
  facts: MaskingFacts,
  seen: SeenCaller[],
  formats: Record<string, string>,
  now = Date.now()
): CheckFix | null {
  const access: AccessSettings | null = facts.people.access;
  switch (c.id) {
    case 'access.ai':
      return {
        change: 'ai',
        params: {},
        access: { ai: 'masked' },
        affected: names(seen.filter(s => s.viaAi).map(s => s.name)),
      };
    case 'access.admins_all':
      return {
        change: 'admins',
        params: {},
        access: { admins: { mode: 'selected' } },
        affected: names(seen.filter(s => s.kind === 'person').map(s => s.name)),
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
          keysOf(
            facts,
            (col, role) =>
              col.tier === 'restricted' && !!role && roles.includes(role)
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
          keysOf(facts, col => masks.some(m => m.class === col.class))
        ),
      };
    }
    default:
      return null;
  }
}
