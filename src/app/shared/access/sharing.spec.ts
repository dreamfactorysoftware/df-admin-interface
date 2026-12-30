import { sharedWith } from './sharing';

const key = (keyId: number, name: string, roleId: number | null = 1) => ({
  keyId,
  name,
  roleId,
});

describe('sharedWith', () => {
  const keys = [key(1, 'Portal'), key(2, 'Batch job'), key(3, 'Other', 2)];

  it('names the other keys with the role', () => {
    expect(sharedWith(keys, 1, 1)).toBe('Batch job');
    expect(sharedWith(keys, 2, 3)).toBe('');
  });

  it('says nothing about keys without a role', () => {
    expect(sharedWith([key(1, 'a', null), key(2, 'b', null)], null, 1)).toBe(
      ''
    );
  });

  it('counts those after the third', () => {
    const many = ['a', 'b', 'c', 'd', 'e'].map((name, i) => key(i, name));
    expect(sharedWith(many, 1)).toBe('a, b, c, +2');
  });
});
