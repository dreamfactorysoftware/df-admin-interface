import type { Caller } from '../access/access.types';
import type { FieldChange, LoggedChange, Press } from './calls.types';
import { KINDS, Names, andList, changeLines, linkState } from './change-words';
import { inOrder, pressWords, removesWords } from './press-words';

/** What became true, around the name, which is a link. */
export interface Became {
  before: string;
  name: string;
  after: string;
}

const isOn = (raw: unknown) => ['true', '1'].includes(`${raw}`);
const only = ({ changes }: LoggedChange, field: string): FieldChange | null =>
  changes.length === 1 && changes[0].field === field ? changes[0] : null;

/** The change as a sentence of what is so since. `rest`: the lines of its
 *  details that the sentence does not say. Null: no sentence for it, so its
 *  title stands. */
export function became(
  press: Press,
  names?: Names
): (Became & { rest: string[] }) | null {
  const [change, ...others] = inOrder(press.entries);
  const words = pressWords(press, names);
  // Several of a kind: the title names them all.
  if (words.name !== change.name) return null;
  const kind = KINDS[change.type]?.one ?? change.type.replace(/_/g, ' ');
  if (change.action === 'created' && change.type !== 'role') {
    return {
      before: `New ${kind}`,
      name: change.name,
      after: '',
      rest: words.details,
    };
  }
  if (change.action === 'deleted') {
    return {
      before: kind[0].toUpperCase() + kind.slice(1),
      name: change.name,
      after: 'is gone',
      rest: words.details,
    };
  }
  if (others.length) return null;
  const { type, action, name } = change;
  const lines = changeLines(change, names);
  const said = (before: string, after: string, rest: string[] = []) => ({
    before,
    name,
    after,
    rest,
  });
  if (type === 'key' && action === 'changed' && !linkState(change.changes)) {
    const on = only(change, 'is_active');
    const note = change.note ? [change.note] : [];
    if (on) return said('', isOn(on.new) ? 'works again' : 'is stopped', note);
    const owner = only(change, 'owner');
    if (owner) {
      return owner.new
        ? said(`${owner.new} runs`, '', note)
        : said('Nobody is entered for', '', note);
    }
    if (change.changes.some(({ field }) => field === 'api_key')) {
      return said(
        '',
        'has a new key',
        lines
          .filter(line => line !== 'Started')
          .map(line => line.replace(/^Got a new key, the/, 'The'))
      );
    }
    const role = only(change, 'role_id');
    if (role) {
      const now =
        role.newName || (role.new ? names?.role(Number(role.new)) : null);
      if (now) return said('', `uses the role ${now}`, note);
      if (!role.new) return said('', 'has no role', note);
    }
  }
  const rows = only(change, 'show_rows');
  if (type === 'charged_rows' && rows) {
    return isOn(rows.new)
      ? said('Rows of', 'are shown, which can cost money', lines)
      : said('Rows of', 'are no longer shown', lines);
  }
  if (type !== 'role') return null;
  const at = lines.findIndex(line => /^Can /.test(line));
  if (at < 0) return null;
  return said(
    '',
    lines[at].replace(/^Can /, 'may '),
    lines.filter((_, i) => i !== at)
  );
}

/** The change the other way round. */
const reversed = (change: LoggedChange): LoggedChange => ({
  ...change,
  note: null,
  // Whoever takes it back does that, whoever made it.
  origin: null,
  action:
    change.action === 'created'
      ? 'deleted'
      : change.action === 'deleted'
        ? 'created'
        : 'changed',
  changes: change.changes.map(one => ({
    ...one,
    old: one.new,
    new: one.old,
    oldName: one.newName,
    newName: one.oldName,
  })),
});

const LINES = 2;

/** What is so once this press is taken back, read from the change itself. The
 *  short one says how many more there are, `all` names every one. */
export function ifUndone(press: Press, names?: Names, all = false): string {
  const removes = removesWords(press).replace(/^This deletes/, 'Deletes');
  const entries = inOrder(press.entries).filter(
    ({ action }) => action !== 'created'
  );
  const lines = entries.flatMap(change => {
    const kind = KINDS[change.type]?.one ?? change.type;
    if (change.action === 'deleted') {
      return [`The ${kind} ${change.name} is back`];
    }
    const on = change.changes.find(({ field }) => field === 'is_active');
    if (change.type === 'charged_rows') {
      return [`Rows of ${change.name} are no longer shown`];
    }
    const others = changeLines(
      {
        ...reversed(change),
        changes: reversed(change).changes.filter(
          ({ field }) => field !== 'is_active'
        ),
      },
      all && names ? { ...names, whole: true } : names
    );
    return [
      ...(on
        ? [
            isOn(on.old)
              ? `${change.name} works again`
              : `${change.name} is ${change.type === 'key' ? 'stopped' : 'off'}`,
          ]
        : []),
      ...others.map(line =>
        /^Can /.test(line) ? line.replace(/^Can/, `${change.name} can`) : line
      ),
    ];
  });
  // One line more is as short as the words that there is one.
  const shown =
    all || lines.length <= LINES + 1 ? lines : lines.slice(0, LINES);
  const more = lines.length - shown.length;
  return [
    removes,
    ...shown.map(line => `${line}.`),
    ...(more ? [`${more} more.`] : []),
  ]
    .filter(Boolean)
    .join(' ')
    .replace(/\.\./g, '.');
}

/** Whether somebody could do less afterwards. */
export function takesAway(press: Press): boolean {
  if (press.undo?.removes?.length) return true;
  return press.entries.some(change => {
    if (change.action === 'deleted') return false;
    if (change.action === 'created') return true;
    return change.changes.some(({ field, old, new: now }) => {
      if (field === 'is_active') return !isOn(old);
      if (field === 'role_id') return true;
      if (field !== 'access') return false;
      const mask = (row: unknown) =>
        (row as { verbMask?: number } | null)?.verbMask ?? 0;
      return !!(mask(now) & ~mask(old));
    });
  });
}

/** The keys that would notice, by name. Null: not known. */
export function whoUses(
  press: Press,
  callers: Caller[] | null
): string[] | null {
  if (!callers) return null;
  const has = (type: string, id: number | null) =>
    press.entries.some(
      entry => entry.type === type && Number(entry.recordId) === id
    );
  return callers
    .filter(
      ({ keyId, roleId, active }) =>
        active && (has('key', keyId) || has('role', roleId))
    )
    .map(({ name }) => name);
}

/** "No key uses it.", "Web and Portal use it." Empty where it says nothing. */
export function usersWords(press: Press, users: string[] | null): string {
  const [first] = inOrder(press.entries);
  if (!users || first.type !== 'role') return '';
  return users.length
    ? `${andList(users)} ${users.length === 1 ? 'uses' : 'use'} it.`
    : 'No key uses it.';
}

/** Why there is no Undo, and which one has to come first. */
export function insteadOfUndo(
  press: Press,
  newer: Press[],
  when: (at: Date) => string
): string {
  if (press.entries.every(({ type }) => type === 'question')) {
    return 'Nothing changed by asking';
  }
  if (press.undo?.reason === 'changed_since') {
    const ids = new Set(press.entries.map(at));
    const first = [...newer]
      .reverse()
      .find(
        one =>
          !one.undone &&
          one.undo?.possible &&
          one.entries.some(entry => ids.has(at(entry)))
      );
    if (first) return `Changed since, undo ${when(first.at)} first`;
  }
  if (press.undone || !press.undo || press.undo.possible) return '';
  if (
    press.entries.some(
      ({ action, changes }) =>
        action === 'changed' && changes.some(({ field }) => field === 'api_key')
    )
  ) {
    return 'The old key cannot come back';
  }
  switch (press.undo.reason) {
    case 'changed_since':
      return 'Changed again since';
    case 'gone':
      return 'It no longer exists';
    case 'in_use':
      return 'Something else uses it now';
    case 'cost_not_acknowledged':
      return 'Only at the API, where the cost is confirmed';
    case 'not_kept':
      return press.entries.some(({ action }) => action === 'deleted')
        ? 'What is deleted is not kept'
        : 'Not from here';
    default:
      return '';
  }
}

/** Words for the link to the page where it can be taken back all the same;
 *  empty where there is no such page. A new key does not bring the old one
 *  back, and what is gone has no page. */
export function atItsPage(press: Press): string {
  if (press.undone || !press.undo || press.undo.possible) return '';
  const [first] = inOrder(press.entries);
  if (
    first.action === 'deleted' ||
    first.type === 'question' ||
    first.changes.some(
      ({ field }) => first.action === 'changed' && field === 'api_key'
    )
  ) {
    return '';
  }
  const deletes = first.action === 'created';
  switch (press.undo.reason) {
    case 'not_kept':
    case 'in_use':
    case 'changed_since':
      return deletes ? 'Delete it at its page' : 'Change it at its page';
    case 'cost_not_acknowledged':
      return 'Confirm the cost at the API';
    default:
      return '';
  }
}
const at = ({ type, recordId }: LoggedChange) => `${type}/${recordId}`;
