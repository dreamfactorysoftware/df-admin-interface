import { canCall, verbsFor } from './access-rule';
import { RoleRow, rowsToRead } from './allow-table.logic';

let id = 0;
const row = (
  component: string | null,
  verbMask: number,
  more: Partial<RoleRow> = {}
): RoleRow => ({ id: ++id, serviceId: 7, component, verbMask, ...more });

/** The rows as the role has them once the answer was saved. */
function saved(rows: RoleRow[], table = 'events') {
  const changes = rowsToRead(rows, 7, 'claims', table) ?? [];
  const next = rows.map(r => {
    const change = changes.find(c => c['id'] === r.id);
    return change ? { ...r, verbMask: change['verb_mask'] as number } : r;
  });
  const added = changes
    .filter(c => !c['id'])
    .map(c =>
      row(c['component'] as string, c['verb_mask'] as number, {
        requestorMask: c['requestor_mask'] as number,
      })
    );
  return [...next, ...added].map(r => ({
    service: r.serviceId === null ? null : 'claims',
    component: r.component,
    verbMask: r.verbMask,
    requestorMask: r.requestorMask ?? 3,
  }));
}

describe('rowsToRead', () => {
  it.each([
    ['the whole API', row('*', 2)],
    ['every table', row('_table/*', 2)],
    ['every API', row('*', 2, { serviceId: null })],
  ])('keeps the inserts that a row for %s allows', (_, wide) => {
    const rows = saved([wide]);
    expect(canCall(rows, 'claims', 'GET', '_table/events')).toBe(true);
    expect(canCall(rows, 'claims', 'POST', '_table/events')).toBe(true);
    expect(canCall(rows, 'claims', 'DELETE', '_table/events')).toBe(false);
  });

  it.each([0, 2])('opens a list that a row of its own closes, %s', mask => {
    const rows = saved([row('_table/events', mask)]);
    expect(canCall(rows, 'claims', 'GET', '_table/events')).toBe(true);
    expect(canCall(rows, 'claims', 'GET', '_table/events/1')).toBe(true);
  });

  it('gives the key a row of its own when there is one for scripts', () => {
    const rows = saved([row('_table/events/*', 31, { requestorMask: 2 })]);
    expect(verbsFor(rows, 'claims', '_table/events')).toBe(1);
    expect(verbsFor(rows, 'claims', '_table/events', 2)).toBe(31);
  });

  it('is for scripts too only where the role is', () => {
    const scripts = (requestorMask: number) =>
      verbsFor(
        saved([row('_table/claims/*', 1, { requestorMask })]),
        'claims',
        '_table/events',
        2
      );
    expect(scripts(1)).toBe(0);
    expect(scripts(3)).toBe(1);
    // Nothing is said of this API yet.
    expect(verbsFor(saved([]), 'claims', '_table/events', 2)).toBe(1);
  });

  it('copes with a row for the root of an API', () => {
    const rows = saved([row(null, 1), row('_table/claims/*', 1)]);
    expect(canCall(rows, 'claims', 'GET', '_table/events')).toBe(true);
  });

  it('leaves a role with row filters to a person', () => {
    const filtered = row('_table/*', 2, { filters: [{ name: 'region' }] });
    expect(rowsToRead([filtered], 7, 'claims', 'events')).toBeNull();
  });
});
