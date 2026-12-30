import { apartIn, linkedKeys, mended } from './column-picks';
import type { RecordColumn, ScannedValue } from './one-record';
import { personalByScan, withAlike } from './personal-data';

const stand = { format: 'number', label: 'Number', example: '-7' } as const;
const stand0 = { format: 'number', example: '-7' };
const visits = {
  service: 'crm',
  table: 'visits',
  column: 'person_id',
  verdict: 'review',
  format: 'number',
  example: '-7',
  formats: [stand, { format: 'redact', label: 'Redact', example: null }],
} as ScannedValue;
const people = {
  service: 'crm',
  table: 'people',
  column: 'person_id',
  verdict: 'clear',
  alike: { class: 'special_category', with: ['crm.visits.person_id'] },
} as ScannedValue;
const linked = linkedKeys([visits, people]);

describe('a key that names the same record as a personal column', () => {
  it('is listed as personal, with the stand-in of the other', () => {
    const all = withAlike([visits, people]);
    expect(all[1]).toMatchObject({ format: 'number', example: '-7' });
    expect(personalByScan(all).get('people')).toEqual(['person_id']);
  });

  it('has the same stand-in when the other is in another list', () => {
    const own = { format: 'number', example: '-9' } as const;
    const told = { ...people, alike: { ...people.alike!, asLinked: own } };
    expect(withAlike([told])[0]).toMatchObject({
      format: 'number',
      example: '-9',
      formats: [own],
    });
    expect(withAlike([people], [people, visits])[0]).toMatchObject(stand0);
  });

  it('waits for a decision as long as the other does', () => {
    const as = (verdict: string) =>
      withAlike([{ ...visits, verdict } as ScannedValue, people])[1].verdict;
    expect(as('review')).toBe('review');
    expect(as('masked')).toBe('masked');
  });

  it('stays as it is where a server says nothing of it', () => {
    const plain = { ...people, alike: null };
    expect(withAlike([visits, plain])[1]).toBe(plain);
  });

  it('is linked to it, whether or not the table points there', () => {
    expect(linked.get('people.person_id')).toEqual(['visits.person_id']);
  });
});

describe('apartIn', () => {
  const comes = (a: 'number' | 'redact' | null, b: 'number' | null) =>
    apartIn(
      new Map([
        ['visits.person_id', a],
        ['people.person_id', b],
      ]),
      linked
    );

  it('names the key that no longer matches, once', () => {
    expect([...comes('redact', 'number')]).toEqual([
      ['visits.person_id', 'people.person_id'],
    ]);
    expect(comes(null, 'number').size).toBe(1);
  });

  it('is quiet while both come alike', () => {
    expect(comes('number', 'number').size).toBe(0);
    expect(comes(null, null).size).toBe(0);
  });
});

describe('mended', () => {
  it('takes back what was chosen for them', () => {
    const known = () => visits as unknown as RecordColumn;
    const forms = new Map([['visits.person_id', 'redact' as const]]);
    expect(mended(forms, 'people.person_id', linked, known).size).toBe(0);
  });

  it('gives a stand-in to one that has another form of its own', () => {
    const known = (id: string) =>
      ({
        ...visits,
        format: id.startsWith('v') ? 'redact' : 'number',
      }) as unknown as RecordColumn;
    expect([...mended(new Map(), 'visits.person_id', linked, known)]).toEqual([
      ['visits.person_id', 'number'],
    ]);
  });
});
