import {
  FormArray,
  FormControl,
  FormGroup,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { RoleServiceAccessType } from '../../shared/types/roles';
import { RoleRow } from '../role-rows';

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

const sum = (bits: number[] | null) => (bits ?? []).reduce((a, b) => a | b, 0);

/** The row as the access rule reads it, or null while it is not filled in. */
export function toRoleRow(
  form: FormGroup,
  apiName: (id: number) => string | undefined
): RoleRow | null {
  const { service, component, access, requester, advancedFilters } =
    form.getRawValue();
  if (service === null || component === null) return null;
  return {
    service: service ? (apiName(service) ?? `#${service}`) : null,
    component,
    verbMask: sum(access),
    requestorMask: sum(requester),
    filtered: !!advancedFilters?.length,
    filters: advancedFilters?.length ? JSON.stringify(advancedFilters) : '',
  };
}

/** Added and never filled in, so there is nothing to lose or to save. */
export function isBlank(form: FormGroup): boolean {
  const { id, service, component } = form.getRawValue();
  return !id && service === null && component === null;
}

/** A saved row stays in the form, hidden and disabled, because the save has to
 *  name it. */
export function dropRow(
  rows: FormArray,
  visible: boolean[],
  form: FormGroup
): void {
  const index = rows.controls.indexOf(form);
  if (index < 0) return;
  if (form.get('id')?.value) {
    visible[index] = false;
    form.disable();
  } else {
    visible.splice(index, 1);
    rows.removeAt(index);
  }
}
