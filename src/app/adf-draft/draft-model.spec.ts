import {
  DraftCaller,
  DraftColumn,
  Known,
  RoleLine,
  accessFrom,
  bodyOf,
  calls,
  callsChanged,
  emptyAccess,
  gets,
  getsSomething,
  linesFor,
  newCaller,
  tablesOf,
  withCall,
  withVerbs,
} from './draft-model';

const TABLES = ['claims', 'members', 'rates'];
const line = (component: string, verbMask: number): RoleLine => ({
  service: 'shop',
  component,
  verbMask,
  requestorMask: 3,
  filters: [],
  filterOp: 'AND',
});
const inShort = (access: Parameters<typeof linesFor>[1], agent = false) =>
  linesFor('shop', access, agent).map(
    ({ component, can }) => `${component} ${can}`
  );

describe('accessFrom and linesFor', () => {
  it('reads single tables and writes them again', () => {
    const access = accessFrom(
      [line('_table/claims/*', 1), line('_table/', 1), line('_proc/*', 2)],
      'shop',
      'tables',
      TABLES
    );
    expect(tablesOf(access, TABLES)).toEqual(['claims']);
    expect(access.every).toBeNull();
    expect(inShort(access)).toEqual([
      '_table/claims/* r',
      '_table/ r',
      '_proc/* c',
    ]);
  });

  it('does not add the list of tables for somebody who has tables without', () => {
    const read = (...lines: RoleLine[]) =>
      accessFrom(lines, 'shop', 'tables', TABLES);
    const more = (access: ReturnType<typeof read>) =>
      inShort(withVerbs(access, 'orders', ['read']));
    expect(more(read(line('_table/claims/*', 1)))).toEqual([
      '_table/claims/* r',
      '_table/orders/* r',
    ]);
    // Somebody new here gets it, and who can list them today goes on.
    expect(more(read())).toEqual(['_table/orders/* r', '_table/ r']);
    expect(more(read(line('_table/claims/*', 1), line('_table/', 1)))).toEqual([
      '_table/claims/* r',
      '_table/orders/* r',
      '_table/ r',
    ]);
  });

  it('leaves for whom each line is, and a new one follows them', () => {
    const of = (
      component: string,
      verbMask: number,
      requestorMask: number
    ) => ({
      ...line(component, verbMask),
      requestorMask,
    });
    const whom = (access: Parameters<typeof linesFor>[1]) =>
      linesFor('shop', access).map(
        ({ component, can, requestorMask }) =>
          `${component} ${can} ${requestorMask}`
      );
    const apps = accessFrom(
      [of('_table/claims/*', 1, 1), of('_table/members/*', 3, 2)],
      'shop',
      'tables',
      TABLES
    );
    expect(tablesOf(apps, TABLES)).toEqual(['claims']);
    expect(whom(withVerbs(apps, 'rates', ['read']))).toEqual([
      '_table/claims/* r 1',
      '_table/rates/* r 1',
      '_table/members/* rc 2',
    ]);
    const mixed = accessFrom(
      [of('_table/*', 1, 3), of('_table/claims/*', 1, 1)],
      'shop',
      'tables',
      TABLES
    );
    expect(whom(withVerbs(mixed, 'members', []))).toEqual([
      '_table/claims/* r 1',
      '_table/rates/* r 3',
      '_table/ r 1',
    ]);
    const whole = accessFrom(
      [of('*', 1, 1), of('*', 2, 2)],
      'shop',
      'whole',
      []
    );
    expect(whom(withVerbs(whole, null, ['read', 'create']))).toEqual([
      '* rc 1',
      '* c 2',
    ]);
    expect(whom(withVerbs(emptyAccess(), 'claims', ['read']))).toEqual([
      '_table/claims/* r 3',
      '_table/ r 3',
    ]);
  });

  it('keeps a line for all tables open for those that come later', () => {
    const access = accessFrom([line('_table/*', 15)], 'shop', 'tables', TABLES);
    expect(access.every).toEqual(['read', 'create', 'change']);
    expect(inShort(access)).toEqual(['_table/* rcu']);
  });

  it('leaves the line about the whole API when one table gets something else', () => {
    const all = accessFrom([line('*', 1)], 'shop', 'tables', TABLES);
    const closed = withVerbs(all, 'members', [], TABLES);
    expect(gets(closed, 'members')).toEqual([]);
    expect(gets(closed, 'claims')).toEqual(['read']);
    // Tables by their names, in place of the line about the whole API.
    expect(inShort(closed)).toEqual([
      '_table/claims/* r',
      '_table/rates/* r',
      '_table/ r',
      '_schema/* r',
      '_proc/* r',
      '_func/* r',
    ]);
    const everywhere = accessFrom(
      [{ ...line('*', 1), service: '' }],
      'shop',
      'tables',
      TABLES
    );
    expect(inShort(withVerbs(everywhere, 'members', [], TABLES))).toEqual([
      '_table/members/* ',
      '_table/members ',
    ]);
    // A draft that was left comes back as text.
    const kept = JSON.parse(JSON.stringify(all)) as typeof all;
    expect(inShort(withVerbs(kept, 'members', ['read', 'create']))).toEqual([
      '* r',
      '_table/members/* rc',
    ]);
    // What an agent looks at first is open with it.
    expect(
      inShort(withVerbs(all, 'members', ['read', 'create']), true)
    ).toEqual(['* r', '_table/members/* rc']);
  });

  it('keeps a line about all tables beside the one about the whole API', () => {
    const all = accessFrom(
      [line('*', 1), line('_table/*', 3)],
      'shop',
      'tables',
      TABLES
    );
    expect(
      inShort(withVerbs(all, 'members', ['read', 'create', 'change']))
    ).toEqual(['* r', '_table/* rc', '_table/members/* rcu']);
  });

  it('names the others where one table gets less than all', () => {
    const every = { ...emptyAccess(), every: ['read' as const] };
    const but = withVerbs(every, 'members', [], TABLES);
    expect(but.every).toBeNull();
    expect(tablesOf(but, TABLES)).toEqual(['claims', 'rates']);
    expect(inShort(but, true)).toEqual([
      '_table/claims/* r',
      '_table/rates/* r',
      '_table/ r',
      '_schema/claims/* r',
      '_schema/rates/* r',
      '_spec r',
    ]);
    const stored = accessFrom([line('_table/*', 3)], 'shop', 'tables', TABLES);
    expect(inShort(withVerbs(stored, 'rates', ['read'], TABLES))).toEqual([
      '_table/claims/* rc',
      '_table/members/* rc',
      '_table/rates/* r',
      '_table/ r',
    ]);
  });

  it('does not leave a closed table to a line about every API', () => {
    const all = accessFrom(
      [{ ...line('*', 1), service: '' }, line('_table/*', 1)],
      'shop',
      'tables',
      TABLES
    );
    const lines = inShort(withVerbs(all, 'members', [], TABLES));
    expect(lines.slice(0, 4)).toEqual([
      '_table/* ',
      '_table/claims/* r',
      '_table/rates/* r',
      '_table/ r',
    ]);
  });

  it('does not repeat a line about all APIs', () => {
    const all = accessFrom(
      [{ ...line('*', 1), service: '' }],
      'shop',
      'tables',
      TABLES
    );
    expect(inShort(withVerbs(all, 'members', ['read', 'create']))).toEqual([
      '_table/members/* rc',
    ]);
  });

  it('keeps single paths of an API without tables', () => {
    const access = accessFrom(
      [line('*', 1), line('orders/*', 3)],
      'shop',
      'whole',
      []
    );
    expect(inShort(withVerbs(access, null, ['read', 'create']))).toEqual([
      '* rc',
      'orders/* rc',
    ]);
  });

  it('takes the line about the whole API apart when all tables change', () => {
    const all = accessFrom([line('*', 1)], 'shop', 'tables', TABLES);
    const access = withVerbs(
      { ...all, every: ['read', 'create'], tables: {} },
      'members',
      [],
      TABLES
    );
    expect(inShort(access)).toEqual([
      '_table/claims/* rc',
      '_table/rates/* rc',
      '_table/ r',
      '_schema/* r',
      '_proc/* r',
      '_func/* r',
    ]);
  });

  it('lets an agent read what the columns are', () => {
    const access = withVerbs(emptyAccess(), 'claims', ['read']);
    expect(inShort(access, true)).toEqual([
      '_table/claims/* r',
      '_table/ r',
      '_schema/claims/* r',
      '_spec r',
    ]);
  });

  it('gives an API without tables as a whole', () => {
    const access = withVerbs(emptyAccess(), null, ['read', 'create']);
    expect(inShort(access)).toEqual(['* rc']);
    expect(linesFor('shop', emptyAccess())).toEqual([]);
  });
});

describe('bodyOf', () => {
  const column = (
    name: string,
    stands: DraftColumn['stands'],
    kind: string | null = null
  ): DraftColumn => ({ id: `shop.members.${name}`, name, kind, stands });
  const known = (): Known => ({
    tables: () => TABLES,
    columns: (_, table) =>
      table === 'members'
        ? [
            column('id', 'plain'),
            column('mail', 'personal', 'email'),
            column('joined', 'decide'),
          ]
        : [],
  });
  const access = withVerbs(emptyAccess(), 'members', ['read']);
  const reader = newCaller(1, {
    name: 'Portal ',
    access: { shop: access },
    touched: ['shop'],
    limit: { rate: 60, period: 'minute' },
  });
  const never = () => false;

  it('names every personal and every undecided column', () => {
    const body = bodyOf([reader], known(), never, 7);
    expect(body.roles[0]).toMatchObject({ id: null, name: 'Portal' });
    expect(body.keys).toEqual([
      { ref: 'k1', name: 'Portal', role: 'r1', contactId: 7 },
    ]);
    expect(body.limits).toEqual([{ role: 'r1', calls: 60, per: 'minute' }]);
    expect(body.data.map(one => `${one.column} ${one.gets}`)).toEqual([
      'mail covered',
      'joined held',
    ]);
  });

  const rows = (more: Partial<DraftCaller>, had = false) =>
    bodyOf([{ ...reader, ...more }], known(), () => had).data.map(
      ({ column: name, gets: as, why }) => [name, as, ...(why ? [why] : [])]
    );

  it('sends what was chosen for a column, and why it is personal data', () => {
    expect(
      rows({
        columns: {
          'shop.members.mail': 'stored',
          'shop.members.joined': 'stored',
          'shop.members.id': 'nothing',
        },
        real: { 'shop.members': ' Letters ' },
      })
    ).toEqual([
      ['id', 'held'],
      ['mail', 'real', 'Letters'],
      ['joined', 'real'],
    ]);
  });

  it('sends nothing but the named columns', () => {
    // Asked for by name: what nobody has decided about comes, what is
    // personal stays covered.
    expect(rows({ only: { 'shop.members': ['joined', 'mail'] } })).toEqual([
      ['id', 'held'],
      ['mail', 'covered'],
      ['joined', 'real'],
    ]);
  });

  it('says of a table somebody reads already only what was chosen', () => {
    const existing = { role: 4, caller: 'key:9', rights: 'a81' };
    const chosen = { 'shop.members.joined': 'nothing' as const };
    expect(rows({ existing, columns: chosen }, true)).toEqual([
      ['joined', 'held'],
    ]);
    const body = bodyOf(
      [{ ...reader, existing, touched: [], columns: chosen }],
      known(),
      () => true
    );
    // The rights are left alone, and everybody else it changes is named.
    expect(body.roles[0].access).toEqual([]);
    expect(body.for).toEqual(['key:9']);
    expect(body.data).toHaveLength(1);
  });

  it('means the AI sessions of an agent as well', () => {
    const body = bodyOf([{ ...reader, kind: 'agent' }], known(), never);
    expect(body.data.every(({ ai }) => ai)).toBe(true);
  });

  it('leaves alone what somebody had before', () => {
    const body = bodyOf(
      [
        {
          ...reader,
          existing: { role: 4, caller: 'key:9', rights: 'a81' },
          hadLimit: { rate: 60, period: 'minute' },
        },
      ],
      known(),
      () => true
    );
    expect(body.roles[0]).toMatchObject({ id: 4, basedOn: 'a81', remove: [] });
    expect(body.keys).toEqual([]);
    expect(body.limits).toEqual([]);
    expect(body.data).toEqual([]);
  });
});

describe('stored procedures', () => {
  const read = (...lines: RoleLine[]) =>
    accessFrom(lines, 'shop', 'tables', TABLES);

  it('lets one be called and leaves the others and the tables', () => {
    const access = withCall(
      read(line('_table/claims/*', 1)),
      'shop',
      'close_month',
      true
    );
    expect(calls(access, 'close_month')).toBe(true);
    expect(calls(access, 'close_year')).toBe(false);
    expect(inShort(access)).toEqual([
      '_table/claims/* r',
      '_proc/close_month rc',
    ]);
    expect(withCall(access, 'shop', 'close_month', false).rest).toEqual([]);
  });

  it('takes one from somebody who may call them all', () => {
    const access = withCall(
      read(line('_proc/*', 3)),
      'shop',
      'close_month',
      false
    );
    expect(calls(access, 'close_month')).toBe(false);
    expect(calls(access, 'add_rate')).toBe(true);
    expect(inShort(access)).toEqual(['_proc/* rc', '_proc/close_month ']);
    // Given back it is as it was.
    expect(withCall(access, 'shop', 'close_month', true).rest).toHaveLength(1);
  });

  it('counts those of a line about the whole API', () => {
    const access = read(line('*', 31));
    expect(calls(access, 'close_month')).toBe(true);
    const less = withCall(access, 'shop', 'close_month', false);
    expect(calls(less, 'close_month')).toBe(false);
    expect(inShort(less)).toEqual(['* rcud', '_proc/close_month ']);
  });

  it('does not take reading the list for calling', () => {
    expect(calls(read(line('_proc/*', 1)), 'close_month')).toBe(false);
  });

  it('is enough for a caller, and an agent can look them up', () => {
    const access = withCall(emptyAccess(), 'shop', 'close_month', true);
    expect(getsSomething(newCaller(1, { access: { shop: access } }))).toBe(
      true
    );
    expect(inShort(access, true)).toEqual(['_proc/close_month rc', '_proc r']);
  });

  it('says what is more and what is less than before', () => {
    const before = { shop: read(line('_proc/add_rate', 3)) };
    const access = {
      shop: withCall(
        withCall(before.shop, 'shop', 'add_rate', false),
        'shop',
        'close_month',
        true
      ),
    };
    expect(callsChanged({ access, before }, 'shop', [])).toEqual({
      more: ['close_month'],
      less: ['add_rate'],
    });
  });
});
