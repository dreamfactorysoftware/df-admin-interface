import {
  columnState,
  decidedBy,
  decidedKey,
  groupCounts,
  groupOf,
  isLikely,
  kindFor,
  namesIn,
  openBecause,
  twinOf,
  reasonMissing,
  restWords,
  toCheckAmong,
  uncheckedWhy,
} from './column-state';
import { realValues, valuesCaller } from '../shared/access/real-values.fixture';
import { column } from './dm-testing';
import { EvidenceLine, MaskedColumn } from './data-masking.types';

const clear = (texts: string[], over: Partial<MaskedColumn> = {}) =>
  column({
    verdict: 'clear',
    class: null,
    tier: null,
    evidence: {
      total: 0,
      thresholdReview: 40,
      thresholdMask: 70,
      lines: texts.map(
        (text): EvidenceLine => ({
          kind: 'name',
          points: /^\+/.test(text) ? 15 : 0,
          text,
        })
      ),
    },
    ...over,
  });
const noMatch = 'Column name "status" matches no class';

describe('column state', () => {
  it.each([
    [[noMatch], 'noMatch'],
    [[noMatch, 'Only 0 non-null values sampled'], 'noValues'],
    [['+Column name "name"', 'Only 4 non-null values sampled'], 'fewValues'],
    [[noMatch, 'Key column, never classified'], 'key'],
    [[], 'noMatch'],
  ])('%j is not checked: %s', (lines, why) => {
    expect(uncheckedWhy(clear(lines))).toBe(why);
    expect(columnState(clear(lines))).toBe(
      why === 'noMatch' ? 'unchecked' : 'notChecked'
    );
  });

  it.each([
    ['key_column', 'key'],
    ['no_values', 'noValues'],
    ['few_values', 'fewValues'],
  ] as const)('takes the reason %s from the server', (uncheckedReason, why) => {
    const c = clear([], { checked: false, uncheckedReason });
    expect(uncheckedWhy(c)).toBe(why);
    expect(columnState(c)).toBe('notChecked');
  });

  it('knows where the reason of a decision is still missing', () => {
    const c = clear([], { source: 'admin', reasonNeeded: true });
    expect(reasonMissing(c)).toBe(true);
    expect(reasonMissing({ ...c, reason: 'A plan code' })).toBe(false);
    expect(reasonMissing({ ...c, reasonNeeded: false })).toBe(false);
  });

  it('values that spoke against the name are an answer', () => {
    const c = clear(['+Column name "name"', '0% of values are known names']);
    expect(columnState(c)).toBe('clear');
  });

  it('a person deciding is an answer; a found column keeps its verdict', () => {
    expect(columnState(clear([noMatch], { source: 'admin' }))).toBe('clear');
    expect(columnState(column({ verdict: 'masked' }))).toBe('masked');
    expect(columnState(column({ verdict: 'review' }))).toBe('review');
  });
});

describe('kindFor and openBecause', () => {
  const linked = {
    code: 'linked',
    text: 'Same as members.member_id',
    columns: [{ table: 'members', column: 'member_id', class: 'email' }],
  } as never;

  it('takes the kind of the scan, or of the columns it goes by', () => {
    expect(kindFor(column({ verdict: 'review', class: 'email' }))).toBe(
      'email'
    );
    const alike = { class: 'email', with: ['a.b.c'] };
    expect(kindFor(clear([], { alike }))).toBe('email');
    expect(kindFor(clear([], { suggestions: [linked] }))).toBe('email');
    expect(kindFor(clear([]))).toBeNull();
  });

  it('says why a person has to decide', () => {
    expect(
      openBecause(clear([], { stands: 'decide', suggestions: [linked] }))
    ).toEqual([
      { key: 'columns.sameRecord', params: { names: 'members.member_id' } },
    ]);
    expect(
      openBecause(clear([], { checked: false, uncheckedReason: 'key_column' }))
    ).toEqual([{ key: 'unchecked.key' }]);
    expect(openBecause(column({ verdict: 'masked' }))).toEqual([]);
  });
});

describe('restWords', () => {
  const t = (key: string, p?: Record<string, unknown>) =>
    `|${key} ${p?.['count']}`;

  it('says only what there is', () => {
    expect(restWords(t, 60)).toBe('|status.nothingFound 60');
    expect(restWords(t, 60, 24)).toBe(
      '|status.notChecked 24|status.nothingFound 36'
    );
    expect(restWords(t, 0)).toBe('');
    expect(restWords(t, null)).toBe('');
  });
});

describe('the four groups', () => {
  const key = { checked: false, uncheckedReason: 'key_column' } as const;
  const same = [{ code: 'same_name' as const, text: 'Like b.note' }];

  it('puts every column into one of them', () => {
    const all = [
      column({ verdict: 'masked' }),
      column({ verdict: 'review' }),
      clear([], key),
      clear([], { suggestions: same }),
      clear([noMatch]),
      clear([], { source: 'admin' }),
    ];
    expect(all.map(groupOf)).toEqual([
      'masked',
      'review',
      'review',
      'review',
      'none',
      'clear',
    ]);
    expect(groupCounts(all)).toEqual({
      masked: 1,
      review: 3,
      none: 1,
      clear: 1,
    });
  });

  it('tells what probably is personal from what the scan could not judge', () => {
    const ofGroup = [
      column({ verdict: 'review' }),
      clear([], { ...key, suggestions: same }),
      clear([], key),
    ];
    expect(ofGroup.map(groupOf)).toEqual(['review', 'review', 'review']);
    expect(ofGroup.map(isLikely)).toEqual([true, true, false]);
    expect(isLikely(column({ verdict: 'masked' }))).toBe(false);
  });

  it('takes the group of the server where it sends one', () => {
    expect(groupOf(clear([noMatch], { stands: 'decide' }))).toBe('review');
    expect(groupOf(clear([], { ...key, stands: 'nothing_found' }))).toBe(
      'none'
    );
  });

  it('asks again where the same name is personal elsewhere, until a reason is there', () => {
    const said = clear([], { source: 'admin', suggestions: same });
    expect(twinOf(said)).toBe('Like b.note');
    expect(groupOf(said)).toBe('review');
    expect(reasonMissing(said)).toBe(true);
    const why = { ...said, reason: 'Only codes' };
    expect(twinOf(why)).toBeNull();
    expect(groupOf(why)).toBe('clear');
  });

  it('names the columns a hint is about, if the server lists them', () => {
    const [hint] = same;
    expect(namesIn(hint)).toBe('');
    expect(
      namesIn({ ...hint, columns: [{ table: 'users', column: 'note' }] })
    ).toBe('users.note');
  });

  it('takes a form for a decision only where nobody had decided', () => {
    const waits = column({
      verdict: 'review',
      source: 'detected',
      class: 'birth_date',
    });
    const redact = 'redact';
    expect(decidedBy(waits, redact)).toBe('birth_date');
    expect(decidedBy(waits, null)).toBeNull();
    expect(decidedBy({ ...waits, verdict: 'masked' }, redact)).toBeNull();
  });

  it('puts what reaches somebody apart from what nobody gets', () => {
    const waits = column({ verdict: 'review', source: 'detected' });
    const reads = (gets: 'check' | 'masked') =>
      realValues([
        valuesCaller('key', 4, {
          waiting: gets === 'check' ? [waits] : [],
        }),
      ]);
    expect(toCheckAmong([waits], reads('check')).now).toEqual([waits]);
    expect(toCheckAmong([waits], reads('masked')).later).toEqual([waits]);
  });

  it('says of a decision whether it came with the sample data', () => {
    const said = column({
      verdict: 'clear',
      source: 'admin',
      decidedBy: 'Ada',
    });
    expect(decidedKey(said)).toBe('decided.clear');
    expect(
      decidedKey({ ...said, decidedBy: 'Sample data', madeBy: 'sample_data' })
    ).toBe('decided.clearSample');
    expect(decidedKey({ ...said, decidedBy: null })).toBe('decided.clearYou');
  });
});
