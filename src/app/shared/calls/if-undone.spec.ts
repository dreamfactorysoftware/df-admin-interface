import type { LoggedChange, Press } from './calls.types';
import { aCaller, aChange } from './calls-testing';
import { changeTitle } from './change-words';
import { whyNot } from './press-words';
import {
  became,
  ifUndone,
  atItsPage,
  insteadOfUndo,
  takesAway,
  usersWords,
  whoUses,
} from './if-undone';

const press = (entry: Partial<LoggedChange>, extra: Partial<Press> = {}) => {
  const change = aChange(entry);
  return { ...change, entries: [change], ...extra } as Press;
};
const key = (field: string, old: unknown, now: unknown, more: object = {}) =>
  press({
    type: 'key',
    recordId: 4,
    name: 'Branch portal',
    changes: [{ field, old, new: now, ...more }],
  });
const said = (one: Press) => {
  const words = became(one);
  return (
    words && [words.before, words.name, words.after].filter(Boolean).join(' ')
  );
};

it('says what comes back when a column that the server covered is given', () => {
  const column = { caller: 'Dashboard', column: 'claims.members.phone' };
  const covered = press({
    type: 'masking',
    name: column.column,
    actor: null,
    origin: 'others_covered',
    changes: [
      {
        field: 'caller_column',
        old: { ...column, values: 'real' },
        new: { ...column, values: 'masked' },
      },
    ],
  });
  expect(ifUndone(covered)).toBe(
    'claims.members.phone for Dashboard: covered values, now real values.'
  );
});

describe('What became true', () => {
  it.each([
    [key('is_active', true, false), 'Branch portal is stopped'],
    [key('is_active', false, true), 'Branch portal works again'],
    [key('owner', null, 'Maya Ortiz'), 'Maya Ortiz runs Branch portal'],
    [
      key('role_id', 1, 2, { newName: 'Reader' }),
      'Branch portal uses the role Reader',
    ],
    [press({ type: 'key', name: 'Old', action: 'deleted' }), 'Key Old is gone'],
  ])('%#', (one, words) => expect(said(one)).toBe(words));

  it('says whether rows that cost money are shown', () => {
    const paid = (now: boolean, more: Partial<Press> = {}) =>
      press(
        {
          type: 'charged_rows',
          recordId: 9,
          name: 'warehouse',
          changes: [{ field: 'show_rows', old: !now, new: now }],
        },
        more
      );
    expect(said(paid(true))).toBe(
      'Rows of warehouse are shown, which can cost money'
    );
    expect(ifUndone(paid(true))).toBe('Rows of warehouse are no longer shown.');
    const off = paid(false, {
      undo: { possible: false, reason: 'cost_not_acknowledged' },
    });
    expect(said(off)).toBe('Rows of warehouse are no longer shown');
    expect(insteadOfUndo(off, [], () => '')).toContain('at the API');
    expect(whyNot(off)).toContain('Cannot be undone here');
    expect(changeTitle(off.entries[0])).toBe('Switched off paid rows of');
  });

  it('keeps what somebody wrote beside it', () =>
    expect(
      became({
        ...key('is_active', true, false),
        entries: [
          { ...key('is_active', true, false).entries[0], note: 'leaked' },
        ],
      })?.rest
    ).toEqual(['leaked']));
});

describe('If you undo it', () => {
  it('is the change read backwards', () => {
    expect(ifUndone(key('is_active', true, false))).toBe(
      'Branch portal works again.'
    );
    expect(ifUndone(key('is_active', false, true))).toBe(
      'Branch portal is stopped.'
    );
  });

  it('says how many more there are, and names all of them when asked', () => {
    const of = (...names: string[]) =>
      ({
        ...press({}),
        entries: names.map((name, id) =>
          aChange({ id, type: 'key', name, action: 'deleted' })
        ),
      }) as Press;
    const four = of('D', 'C', 'B', 'A');
    expect(ifUndone(four)).toBe(
      'The key A is back. The key B is back. 2 more.'
    );
    expect(ifUndone(four, undefined, true)).toBe(
      'The key A is back. The key B is back. The key C is back. The key D is back.'
    );
    // Where only one is left, it is named and not counted.
    expect(ifUndone(of('C', 'B', 'A'))).not.toContain('more');
  });

  it('knows when somebody could do less afterwards', () => {
    expect(takesAway(key('is_active', false, true))).toBe(true);
    expect(takesAway(key('is_active', true, false))).toBe(false);
    expect(takesAway(press({ action: 'created' }))).toBe(true);
  });

  it('names the running keys that would notice', () => {
    const role = press({ type: 'role', recordId: 7 });
    const callers = [
      aCaller({ keyId: 1, name: 'Web', roleId: 7 }),
      aCaller({ keyId: 2, name: 'Off', roleId: 7, active: false }),
      aCaller({ keyId: 3, name: 'Else', roleId: 8 }),
    ];
    expect(whoUses(role, callers)).toEqual(['Web']);
    expect(usersWords(role, ['Web'])).toBe('Web uses it.');
    expect(usersWords(role, ['Web', 'Batch'])).toBe('Web and Batch use it.');
    expect(usersWords(role, [])).toBe('No key uses it.');
    // Not known is not "nobody".
    expect(whoUses(role, null)).toBeNull();
    expect(usersWords(role, null)).toBe('');
  });
});

describe('Instead of Undo', () => {
  const when = () => '09:14';
  const no = (reason: string) =>
    ({ undo: { possible: false, reason } }) as Partial<Press>;

  it('names the change that has to go first', () => {
    const newer = press({ type: 'key', recordId: 4 }, {
      undo: { possible: true },
    } as Partial<Press>);
    const older = press({ type: 'key', recordId: 4 }, no('changed_since'));
    expect(insteadOfUndo(older, [newer], when)).toBe(
      'Changed since, undo 09:14 first'
    );
    expect(insteadOfUndo(older, [], when)).toBe('Changed again since');
  });

  it('leads to the page where it can be done by hand', () => {
    const made = { action: 'created' as const };
    expect(atItsPage(press(made, no('changed_since')))).toBe(
      'Delete it at its page'
    );
    expect(atItsPage(press(made, no('not_kept')))).toBe(
      'Delete it at its page'
    );
    expect(atItsPage(press({}, no('not_kept')))).toBe('Change it at its page');
    // No way back, or no page.
    expect(atItsPage(press({}, no('gone')))).toBe('');
    expect(atItsPage(press({ action: 'deleted' }, no('not_kept')))).toBe('');
    const key = { changes: [{ field: 'api_key', old: null, new: null }] };
    expect(atItsPage(press(key, no('not_kept')))).toBe('');
    expect(
      atItsPage(press(made, { undo: { possible: true } } as Partial<Press>))
    ).toBe('');
  });

  it('says why in a few words', () => {
    expect(insteadOfUndo(press({ type: 'question' }), [], when)).toBe(
      'Nothing changed by asking'
    );
    expect(
      insteadOfUndo(press({ action: 'deleted' }, no('not_kept')), [], when)
    ).toBe('What is deleted is not kept');
    expect(insteadOfUndo(press({}, no('gone')), [], when)).toBe(
      'It no longer exists'
    );
    expect(insteadOfUndo(press({}), [], when)).toBe('');
  });
});
