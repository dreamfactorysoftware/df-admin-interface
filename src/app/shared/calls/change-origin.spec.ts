import { aChange } from './calls-testing';
import { MaskingNote, creditScan, nameCors } from './change-origin';

const at = (seconds: number) => new Date(2026, 11, 25, 10, 0, seconds);
const preview = aChange({
  type: 'masking',
  actor: null,
  actorId: null,
  via: 'console',
  at: at(10),
  changes: [{ field: 'mode', old: 'off', new: 'preview' }],
});
const started: MaskingNote = {
  at: at(9),
  kind: 'scan',
  actor: 'Dora Hale',
  text: 'Scan started',
};
const switched: MaskingNote = {
  at: at(10),
  kind: 'mode',
  actor: 'System',
  text: 'Masking set to Preview after the first scan',
};

describe('creditScan', () => {
  it('names the person who started the scan', () => {
    expect(creditScan(preview, [switched, started])).toMatchObject({
      actor: 'Dora Hale',
      via: 'scan',
    });
  });

  it('leaves the command line what it did itself', () => {
    expect(creditScan(preview, [started])).toBe(preview);
    const off = aChange({
      ...preview,
      changes: [{ field: 'mode', old: 'preview', new: 'off' }],
    });
    expect(creditScan(off, [switched, started])).toBe(off);
  });
});

it('calls a CORS entry by its origin, also when that did not change', () => {
  const entry = { type: 'cors', recordId: 3, name: '*' };
  const rows = nameCors([
    aChange({ ...entry, changes: [{ field: 'max_age', old: 0, new: 60 }] }),
    aChange({
      ...entry,
      changes: [{ field: 'origin', old: null, new: 'https://a.example' }],
    }),
    aChange(),
  ]);
  expect(rows.map(({ name }) => name)).toEqual([
    'https://a.example',
    'https://a.example',
    'Claims analyst',
  ]);
});
