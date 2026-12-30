import { AccessUsageRow } from '../../types/access-usage';
import { AccessUsageTableState } from './access-usage-table-state';

describe('AccessUsageTableState', () => {
  const used = {
    subjectId: 1,
    lastUsedAt: '2026-12-26 03:50:00',
    lastService: 'claims',
    requests30d: 8,
  } as AccessUsageRow;
  const table = () => {
    const state = new AccessUsageTableState();
    state.apply({ available: true, rows: new Map([[1, used]]), meta: null });
    return state;
  };

  it('shows the record while there is no other source', () => {
    expect(table().shown(1)).toBe(used);
  });

  it('shows, sorts and filters by the other source', () => {
    const state = table();
    const at = new Date('2026-12-20T10:00:00Z');
    state.lastOf = () => at;
    expect(state.shown(1)).toMatchObject({
      lastUsedAt: at.toISOString(),
      lastService: null,
      requests30d: null,
    });
    // The cell is drawn again only when something changed.
    expect(state.shown(1)).toBe(state.shown(1));
    expect(state.sortValue(1)).toBe(at.getTime());
    state.lastOf = () => null;
    state.filter.setValue('never');
    expect(state.matches(1)).toBe(true);
  });

  it('keeps the record where both know the same call', () => {
    const state = table();
    state.lastOf = () => new Date('2026-12-26T03:50:00Z');
    expect(state.shown(1)).toBe(used);
  });
});
