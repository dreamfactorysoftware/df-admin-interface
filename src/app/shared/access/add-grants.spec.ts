import { AccessRow, verbsFor } from './access-rule';
import { rowsToAdd } from './add-grants';
import { RoleRow } from './allow-table.logic';
import { GrantRow } from './give-access.logic';

const row = (id: number, component: string, verbMask: number): RoleRow => ({
  id,
  serviceId: 7,
  component,
  verbMask,
  requestorMask: 3,
});
const want = (component: string, verb_mask: number): GrantRow => ({
  service_id: 7,
  component,
  verb_mask,
  requestor_mask: 3,
  filters: [],
  filter_op: 'AND',
});

/** What the role can do once the changes are saved. */
function after(rows: RoleRow[], wanted: GrantRow[]) {
  const changes = rowsToAdd(rows, wanted) ?? [];
  const all: AccessRow[] = [
    ...rows.map(r => ({
      service: 'claims',
      component: r.component,
      verbMask: (changes.find(c => c['id'] === r.id)?.['verb_mask'] ??
        r.verbMask) as number,
      requestorMask: r.requestorMask ?? 3,
    })),
    ...changes
      .filter(c => !c['id'])
      .map(c => ({
        service: 'claims',
        component: c['component'] as string,
        verbMask: c['verb_mask'] as number,
        requestorMask: c['requestor_mask'] as number,
      })),
  ];
  return (path: string) => verbsFor(all, 'claims', path);
}

describe('rowsToAdd', () => {
  it('asks for nothing that is allowed already', () => {
    expect(
      rowsToAdd([row(1, '_table/*', 31)], [want('_table/claims/*', 15)])
    ).toEqual([]);
  });

  it('keeps what a wider row allowed', () => {
    const can = after([row(1, '_table/*', 17)], [want('_table/claims/*', 15)]);
    expect(can('_table/claims/1')).toBe(31);
    expect(can('_table/other/1')).toBe(17);
  });

  it('leaves scripts out where the role has nothing for them', () => {
    const rows = [{ ...row(1, '_table/rates/*', 1), requestorMask: 1 }];
    const of = (from: RoleRow[]) =>
      rowsToAdd(from, [want('_table/claims/*', 15)])?.[0]['requestor_mask'];
    expect(of(rows)).toBe(1);
    expect(of([row(1, '_table/rates/*', 1)])).toBe(3);
    expect(of([])).toBe(3);
  });

  it('widens the row that is there', () => {
    expect(
      rowsToAdd([row(1, '_table/claims/*', 1)], [want('_table/claims/*', 15)])
    ).toEqual([{ id: 1, verb_mask: 15 }]);
  });

  it('opens the list as well when it has a row of its own', () => {
    const can = after(
      [row(1, '_table/claims', 1)],
      [want('_table/claims/*', 15)]
    );
    expect(can('_table/claims')).toBe(15);
    expect(can('_table/claims/1')).toBe(15);
  });

  it('gives a whole API, closer rows included', () => {
    const can = after([row(1, 'reports/*', 1)], [want('*', 15)]);
    expect(can('reports/1')).toBe(15);
    expect(can('')).toBe(15);
  });

  it('leaves a role with filters alone', () => {
    const filtered = { ...row(1, '_table/claims/*', 1), filters: [{}] };
    expect(rowsToAdd([filtered], [want('_table/members/*', 1)])).toBeNull();
  });
});
