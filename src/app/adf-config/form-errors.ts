import { AbstractControl, FormGroup } from '@angular/forms';
import {
  applyServerErrorsToForm,
  normalizeError,
} from 'src/app/shared/utilities/app-error';

/**
 * Shows what a failed save says at the fields it names. Returns the rest, for
 * the message next to the save button.
 */
export function showSaveErrors(form: FormGroup, err: unknown): string {
  const error = normalizeError(err);
  const rest = applyServerErrorsToForm(form, error);
  if (rest.length) return rest.join('\n');
  return error.fields.length ? '' : error.message;
}

/** What an empty field asks for; the rest say "Enter a value". */
const MISSING: Record<string, string> = {
  name: 'name',
  limitName: 'name',
  path: 'path',
  type: 'type',
  serviceId: 'service',
  refServiceId: 'service',
  junctionServiceId: 'service',
  roleId: 'role',
  userId: 'user',
  refTable: 'table',
  junctionTable: 'table',
  field: 'field',
  refField: 'field',
  junctionField: 'field',
  junctionRefField: 'field',
  methods: 'method',
  component: 'component',
  frequency: 'frequency',
};

/** The message under a field; only read while the field is invalid. */
export function fieldError(control: AbstractControl | null): string {
  if (control?.hasError('server')) return control.getError('server');
  const siblings = (control?.parent as FormGroup | null)?.controls ?? {};
  const name = Object.keys(siblings).find(key => siblings[key] === control);
  return `validation.${MISSING[name ?? ''] ?? 'required'}`;
}
