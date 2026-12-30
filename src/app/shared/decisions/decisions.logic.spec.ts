import { reads, realValues, valuesCaller } from '../access/real-values.fixture';
import {
  NOTHING_DECIDED,
  isUnlimited,
  openedBy,
  realColumns,
  stillOpened,
  withOpened,
  withUnlimited,
} from './decisions.logic';

const ANN = { by: 1, byName: 'Ann' };
const BEN = { by: 2, byName: 'Ben' };
type Gets = 'real' | 'masked';
const web = (ssn: Gets, name: Gets, id = 9, called = 'web') =>
  valuesCaller('key', id, {
    name: called,
    values: ssn,
    reads: [reads('claims', 'members', { ssn, name })],
  });
const SSN = 'claims.members.ssn';
const NAME = 'claims.members.name';

describe('decisions about real values', () => {
  it('takes all columns of a caller that somebody went through', () => {
    const now = realValues([web('masked', 'real'), web('real', 'real', 8)]);
    const [first, ...others] = openedBy(
      {
        seenAll: true,
        changes: [{ kind: 'key', id: '9', columns: [] }],
      },
      now,
      now
    );
    expect(first.columns).toEqual([NAME]);
    expect(others).toEqual([]);
  });

  it('leaves out the tables where nothing was set', () => {
    const caller = valuesCaller('key', 9, {
      name: 'web',
      values: 'real',
      reads: [
        reads('claims', 'members', { ssn: 'masked', name: 'real' }),
        reads('claims', 'visits', { diagnosis: 'real' }),
      ],
    });
    const now = realValues([caller]);
    const column = {
      service: 'claims',
      table: 'members',
      column: 'ssn',
      values: 'masked' as const,
    };
    expect(
      openedBy(
        {
          seenAll: true,
          changes: [{ kind: 'key', id: '9', columns: [column] }],
        },
        now,
        now
      )[0].columns
    ).toEqual([NAME]);
  });

  it('takes of a change only what it opened', () => {
    const before = realValues([web('masked', 'real')]);
    const now = realValues([web('real', 'real')]);
    const request = {
      column: {
        service: 'claims',
        table: 'members',
        column: 'ssn',
        values: 'real' as const,
      },
    };
    expect(openedBy(request, before, now)[0].columns).toEqual([SSN]);
    expect(openedBy({ newKeys: 'masked' }, now, now)).toEqual([]);
  });

  it('asks about a column until it was opened for everybody who gets it', () => {
    const values = realValues([
      web('real', 'real'),
      web('real', 'masked', 8, 'app'),
    ]);
    const one = withOpened(
      NOTHING_DECIDED,
      values.callers[0],
      [SSN, NAME],
      ANN
    );
    expect(realColumns(values, one)).toEqual({
      open: [SSN],
      onPurpose: [NAME],
    });
    const both = withOpened(one, values.callers[1], [SSN], BEN);
    expect(realColumns(values, both).open).toEqual([]);
    expect(realColumns(values, both, 'other').onPurpose).toEqual([]);
  });

  it('does not hold for another key that got the same number', () => {
    const decided = withOpened(
      NOTHING_DECIDED,
      web('real', 'real'),
      [SSN],
      ANN
    );
    const later = realValues([web('real', 'masked', 9, 'other')]);
    expect(realColumns(later, decided).open).toEqual([SSN]);
    const unlimited = withUnlimited(
      NOTHING_DECIDED,
      { who: 'key:9', name: 'web' },
      ANN
    );
    expect(isUnlimited(unlimited, { id: 9, name: 'web' })).toBe(true);
    expect(isUnlimited(unlimited, { id: 9, name: 'other' })).toBe(false);
  });

  it('ends once the column is covered again', () => {
    const decided = withOpened(
      NOTHING_DECIDED,
      web('real', 'real'),
      [SSN, NAME],
      ANN
    );
    const { opened } = stillOpened(
      decided,
      realValues([web('masked', 'real')])
    );
    expect(opened[0].columns).toEqual([NAME]);
  });
});
