import type { ValuesCaller } from '../shared/access/real-values';
import type { RuleBook } from '../shared/rules/rule-book';
import type { Api, Column, Kind, Rule } from '../shared/rules/rules.types';

/** The entry of the masking list that answers for a rule: values are set per
 *  role, so anybody with it stands for the others. */
export function callerFor(
  { who, role, callers }: Pick<Rule, 'who' | 'role' | 'callers'>,
  all: ValuesCaller[]
): ValuesCaller | null {
  const ai = who.endsWith(':ai');
  const same = all.filter(
    ({ roleId, kind }) =>
      roleId === role &&
      (ai ? kind === 'agent' : kind === 'key' || kind === 'person')
  );
  return (
    same.find(({ name }) => callers.some(one => one.name === name)) ??
    same[0] ??
    null
  );
}

/** Columns of an API that nobody has decided about, as "table.column". */
export function undecidedOf(
  book: RuleBook,
  api: Api,
  table: string | null
): string[] {
  return book
    .tables(api)
    .names.filter(name => !table || name === table)
    .flatMap(name =>
      (book.facts.values?.columns?.(api.name, name) ?? [])
        .filter(({ kind, settled }) => !kind && !settled)
        .map(({ column }) => `${name}.${column}`)
    );
}

/** Columns of a kind that somebody gets as they are stored. */
export function realOf(
  book: RuleBook,
  api: Api,
  who: string,
  kind: Kind
): Column[] {
  return book
    .tables(api)
    .names.flatMap(table =>
      book.rule(who, api, table)?.verbs.includes('read')
        ? (book.facts.values?.columns?.(api.name, table) ?? [])
            .filter(one => one.kind === kind && one.gets(who)?.way === 'stored')
            .map(({ column }) => ({ table, column }))
        : []
    );
}
