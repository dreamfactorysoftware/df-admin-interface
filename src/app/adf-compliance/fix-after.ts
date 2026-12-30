import { MaskingFacts } from '../adf-data-masking/masking-impact.service';
import { classDef } from '../adf-data-masking/data-masking.catalog';
import {
  ReadColumn,
  ValuesCaller,
  readersOf,
} from '../shared/access/real-values';
import { toCheckIn } from '../shared/access/values-state';
import { CheckFix, grantHours } from './check-fix';
import type { CheckAfter } from './df-check-after.component';
import { BaselineControl, BaselineDetail } from './compliance.types';

const HOUR = 3_600_000;
const isAi = ({ kind }: ValuesCaller) => /^agent/.test(kind);
const isAdmins = ({ kind }: ValuesCaller) =>
  kind === 'admins' || kind === 'agent_as_admin';
/** As the server takes it: without a kind it is among the strictest. */
const isStrict = ({ class: kind }: ReadColumn) =>
  !kind || classDef(kind)?.tier === 'restricted';

/** Whether a setting covers a column that this caller gets as stored. What was
 *  chosen for a single column stays. */
function covers(
  { access }: CheckFix,
  caller: ValuesCaller,
  column: ReadColumn
): boolean {
  if (!access || column.exception) return false;
  return (
    (access.ai === 'masked' && isAi(caller)) ||
    // Somebody with a grant keeps them.
    (!!access.admins?.mode &&
      access.admins.mode !== 'all' &&
      isAdmins(caller) &&
      !caller.peopleReal?.length) ||
    !!access.roles?.some(
      ({ roleId, scope }) =>
        roleId === caller.roleId &&
        scope === 'except_restricted' &&
        isStrict(column)
    )
  );
}

/**
 * What the change of one setting does, worked out from what everybody gets
 * today. A check is named only where nothing is left that keeps it open. Null:
 * it is not known who gets what. `inForce`: false where the setting counts
 * later, so that nothing changes for anybody yet.
 */
export function fixAfter(
  fix: CheckFix,
  { controls }: BaselineDetail,
  { access, values }: MaskingFacts,
  inForce: boolean,
  now = Date.now()
): CheckAfter | null {
  if (!values) return null;
  const still = readersOf(values).flatMap(caller => {
    const columns = caller.reads
      .flatMap(read => read.columns)
      .filter(
        column =>
          column.gets === 'real' && !(inForce && covers(fix, caller, column))
      );
    return columns.length || caller.peopleReal?.length
      ? [{ caller, columns }]
      : [];
  });
  const left = [...new Set(still.map(({ caller }) => caller.name))];
  const newKeys = values.newKeys === 'real';
  // Undecided columns that go out are nobody's by name, so "nobody" is not said.
  const said =
    left.length || newKeys || !toCheckIn(values).now.length ? left : null;
  if (!inForce) return { passes: null, left: said, newKeys };

  const patch = fix.access;
  const mode = patch?.admins?.mode ?? access?.admins.mode;
  const long = (hours: number) =>
    (access?.admins.grants ?? []).some(({ adminId, expiresAt }) => {
      const given = patch?.admins?.grants?.find(g => g.adminId === adminId);
      return given?.duration
        ? parseInt(given.duration, 10) > hours
        : !expiresAt || Date.parse(expiresAt) > now + hours * HOUR;
    });
  const passes = ({ id, code, params, title }: BaselineControl): boolean => {
    switch (id) {
      case 'access.ai':
        return (
          (patch?.ai ?? access?.ai) === 'masked' &&
          !still.some(({ caller }) => isAi(caller))
        );
      case 'access.admins_all':
        return (
          !!mode &&
          mode !== 'all' &&
          !still.some(
            ({ caller, columns }) => caller.kind === 'admins' && columns.length
          )
        );
      case 'access.grant_expiry': {
        const hours = grantHours(title);
        return (
          !!mode &&
          mode !== 'all' &&
          (mode === 'none' || !!hours) &&
          !long(hours ?? 0)
        );
      }
      case 'access.roles_restricted':
        return (
          !!access &&
          !access.roles.some(
            role =>
              role.enabled &&
              role.scope === 'all' &&
              !patch?.roles?.some(({ roleId }) => roleId === role.roleId)
          ) &&
          !still.some(
            ({ caller, columns }) =>
              caller.roleId !== null && columns.some(isStrict)
          )
        );
      case 'masking.format':
        return !!fix.masks && params?.['classes'] === fix.masks.length;
      case 'masking.mode':
        return (
          code === 'real_without_reason' &&
          still.every(({ caller }) => caller.kind === 'admins')
        );
      default:
        return false;
    }
  };
  return {
    passes: controls
      .filter(c => c.status === 'fail' && passes(c))
      .map(({ title }) => title),
    left: said,
    newKeys,
  };
}
