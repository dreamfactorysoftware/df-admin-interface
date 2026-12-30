import { SavedRights, opensAgain, sameRights, wayBack } from './role-undo';

const row = (id: number, component: string, verbMask = 1, extra = {}) => ({
  id,
  serviceId: 10,
  component,
  verbMask,
  requestorMask: 1,
  filters: [] as unknown[],
  filterOp: 'AND',
  ...extra,
});
const role = (
  rows: SavedRights['roleServiceAccessByRoleId'],
  isActive = true
): SavedRights => ({ isActive, roleServiceAccessByRoleId: rows });
const nameOf = () => 'claims';

describe('wayBack', () => {
  it('sends only the rows that differ', () => {
    const before = role([row(1, 'a/*'), row(2, 'b/*'), row(3, 'c/*')]);
    const now = role([row(1, 'a/*'), row(2, 'b/*', 3), row(9, 'd/*')]);
    const sent = wayBack(before, now, 7).roleServiceAccessByRoleId;
    expect(sent).toHaveLength(3);
    expect(sent[0]).toEqual({ id: 9, roleId: null });
    expect(sent[1]).toMatchObject({ id: 2, verbMask: 1, roleId: 7 });
    // It is gone, so it comes back as a new row.
    expect(sent[2]).toMatchObject({ component: 'c/*', roleId: 7 });
    expect(sent[2]).not.toHaveProperty('id');
  });
});

describe('sameRights', () => {
  it('does not mind order and ids', () => {
    expect(
      sameRights(
        role([row(1, 'a'), row(2, 'b')]),
        role([row(5, 'b'), row(6, 'a')])
      )
    ).toBe(true);
    expect(sameRights(role([]), role([], false))).toBe(false);
  });
});

describe('opensAgain', () => {
  const one = role([row(1, '_table/members/*', 3)]);

  it('names what comes back', () => {
    expect(opensAgain(one, role([]), nameOf)).toEqual([
      'claims _table/members/*: GET, POST',
    ]);
    expect(
      opensAgain(one, role(one.roleServiceAccessByRoleId, false), nameOf)
    ).toHaveLength(1);
  });

  it('is empty when going back takes something away', () => {
    expect(opensAgain(role([]), one, nameOf)).toEqual([]);
    expect(opensAgain({ ...one, isActive: false }, one, nameOf)).toEqual([]);
  });

  it('counts a filter that goes again', () => {
    const some = role([
      row(1, '_table/members/*', 3, { filters: [{ name: 'state' }] }),
    ]);
    expect(opensAgain(one, some, nameOf)).toEqual([
      'claims _table/members/*: all records',
    ]);
    expect(opensAgain(some, one, nameOf)).toEqual([]);
  });
});
