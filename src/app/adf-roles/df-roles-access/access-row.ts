import {
  FormArray,
  FormControl,
  FormGroup,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { RoleServiceAccessType } from '../../shared/types/roles';

export type FilterOp = 'AND' | 'OR';

/** Operators that compare with nothing. */
const NO_VALUE = ['is null', 'is not null'];
export const needsValue = (operator: string) => !NO_VALUE.includes(operator);

/** The empty path is a real choice (the service root), so only null is
 *  missing. */
const chosen: ValidatorFn = control =>
  control.value === null ? { required: true } : null;

const valueWhenNeeded: ValidatorFn = control =>
  needsValue(control.parent?.get('expandOperator')?.value)
    ? Validators.required(control)
    : null;

/** The bits of a verb or requester mask, as the toggles hold them. */
export const maskToBits = (mask: number): number[] =>
  [1, 2, 4, 8, 16].filter(bit => (mask & bit) === bit);

export function filterGroup(
  filter: { name?: string; operator?: string; value?: string } = {},
  op: FilterOp = 'AND'
): FormGroup {
  const group = new FormGroup({
    expandField: new FormControl(filter.name ?? '', Validators.required),
    expandOperator: new FormControl(filter.operator ?? '=', {
      validators: Validators.required,
    }),
    expandValue: new FormControl(filter.value ?? '', valueWhenNeeded),
    filterOp: new FormControl(op),
  });
  // Its validator reads the operator, which it could not reach until now.
  group.controls.expandValue.updateValueAndValidity();
  return group;
}

/** One access row: which service, which path, which verbs, from where. */
export function accessGroup(
  row: Partial<Omit<RoleServiceAccessType, 'component'>> & {
    component?: string | null;
  } = {}
): FormGroup {
  return new FormGroup({
    id: new FormControl(row.id ?? null),
    // Null means nothing is chosen yet; 0 is "All services".
    service: new FormControl(row.serviceId ?? null, chosen),
    // The server returns a saved empty path, the service root, as null.
    component: new FormControl(row.component ?? (row.id ? '' : null), chosen),
    access: new FormControl(maskToBits(row.verbMask ?? 1), Validators.required),
    requester: new FormControl(
      maskToBits(row.requestorMask ?? 1),
      Validators.required
    ),
    advancedFilters: new FormArray(
      (row.filters ?? []).map(filter =>
        filterGroup(filter, (row.filterOp?.toUpperCase() as FilterOp) || 'AND')
      )
    ),
  });
}
