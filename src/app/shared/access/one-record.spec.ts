import {
  Answer,
  cameReal,
  cellOf,
  exampleCell,
  sameRecord,
} from './one-record';

const answer = (row: Answer['row'], masked: string[] = []): Answer => ({
  status: 200,
  row,
  masked,
});

describe('one record', () => {
  const ssn = { name: 'ssn', format: 'redact' as const };

  it('covers what came as it is', () => {
    expect(cellOf(answer({ ssn: '911-12-3307' }), ssn)).toEqual({
      kind: 'value',
      text: '911-12-3307',
      personal: true,
    });
    expect(cellOf(answer({ SSN: '911' }), ssn).text).toBe('911');
  });

  it('calls masked only what the answer names', () => {
    const masked = answer({ ssn: '••••••••', note: 'Ada' }, ['ssn', 'note']);
    expect(cellOf(masked, ssn)).toMatchObject({
      kind: 'masked',
      personal: false,
    });
    // Of free text a part stays readable.
    expect(cellOf(masked, { name: 'note', format: 'span' }).personal).toBe(
      true
    );
  });

  it('claims nothing about fields that a shortened list left out', () => {
    const cut = {
      ...answer({ ssn: '•••', email: 'x' }, ['ssn']),
      partial: true,
    };
    expect(cellOf(cut, ssn).kind).toBe('masked');
    expect(cellOf(cut, { name: 'email' }).kind).toBe('unknown');
  });

  it('does not take a missing field for an empty one', () => {
    expect(cellOf(answer({ ssn: null }), ssn).kind).toBe('empty');
    expect(cellOf(answer({}), ssn).kind).toBe('unknown');
    expect(cellOf(null, ssn).kind).toBe('unknown');
  });

  it('draws the example of a scan', () => {
    expect(exampleCell({ name: 'age', format: 'year' }).format).toBe('null');
    expect(exampleCell({ name: 'x', example: 'NAME_1a2b' }).text).toBe(
      'NAME_1a2b'
    );
  });

  it('has nothing to cover where a masked value is null', () => {
    const none = answer({ note: null }, ['note']);
    expect(cellOf(none, { name: 'note', format: 'span' }).personal).toBe(false);
  });

  it('compares two answers by what neither masks', () => {
    const own = answer({ id: 1, ssn: '911' });
    expect(sameRecord(own, answer({ id: 1, ssn: '•••' }, ['ssn']))).toBe(true);
    expect(sameRecord(own, answer({ id: 2, ssn: '•••' }, ['ssn']))).toBe(false);
    expect(
      sameRecord(answer({ ssn: '911' }), answer({ ssn: '•••' }, ['ssn']))
    ).toBe(false);
  });

  it('lists what came as it is', () => {
    const table = {
      name: 'members',
      unscanned: false,
      columns: [ssn, { name: 'email' }, { name: 'phone' }],
    };
    expect(
      cameReal(
        answer({ ssn: '•••', email: 'a@example.com', phone: null }, ['ssn']),
        table
      )
    ).toEqual(['email']);
  });
});
