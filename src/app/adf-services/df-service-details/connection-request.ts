import { ConfigSchema } from 'src/app/shared/types/service';
import { Outgoing } from 'src/app/shared/types/system';

type Values = Record<string, unknown>;

/** Somebody else may know it: it is empty, or it did not work. */
export function isOpen(
  { name }: ConfigSchema,
  values: Values,
  wrong: string[]
): boolean {
  const value = values[name];
  return wrong.includes(name) || value == null || value === '';
}

/** A message to whoever runs the database, naming exactly what is missing. */
export function connectionRequest(
  type: string,
  fields: ConfigSchema[],
  values: Values,
  wrong: string[],
  translate: (key: string, params?: Record<string, unknown>) => string,
  outgoing?: Outgoing | null
): string {
  const lines = fields
    .filter(field => isOpen(field, values, wrong))
    .map(({ name, label, type: kind }) => {
      if (kind === 'password') return translate('password', { label });
      const value = values[name];
      return value ? translate('wrong', { label, value }) : label;
    });
  const port = values['port'];
  const address = outgoing?.known ? outgoing.address : null;
  const from = `${
    !address
      ? 'fromUnknown'
      : outgoing?.known === 'set'
        ? 'from'
        : 'fromNetwork'
  }${port ? 'Port' : ''}`;
  return [
    translate('intro', { type }),
    '',
    ...lines.map(line => `- ${line}`),
    '',
    translate('user'),
    translate(from, { address, port }),
  ].join('\n');
}
