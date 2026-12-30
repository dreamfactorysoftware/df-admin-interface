import {
  baselineToShow,
  knownBaseline,
  rememberBaseline,
} from './baseline-choice';

describe('the baseline to show', () => {
  const list = [
    { id: 'gdpr', adopted: false },
    { id: 'soc2', adopted: true },
    { id: 'hipaa', adopted: true, chosen: true },
  ];
  beforeEach(() => localStorage.clear());

  it('is the chosen one, else one that is followed, else none', () => {
    expect(baselineToShow(list)?.id).toBe('hipaa');
    expect(baselineToShow(list.slice(0, 2))?.id).toBe('soc2');
    expect(baselineToShow(list.slice(0, 1))).toBeUndefined();
    expect(baselineToShow([])).toBeUndefined();
  });

  it('is the one opened last only where none is followed', () => {
    rememberBaseline('gdpr');
    expect(baselineToShow(list)?.id).toBe('hipaa');
    expect(baselineToShow(list, 'soc2')?.id).toBe('soc2');
    const loose = list.map(({ id }) => ({ id, adopted: false }));
    expect(baselineToShow(loose)?.id).toBe('gdpr');
  });

  it('is the one opened last among several that are tracked', () => {
    const tracked = list.map(({ id }) => ({ id, adopted: true }));
    rememberBaseline('soc2');
    expect(baselineToShow(tracked)?.id).toBe('soc2');
  });

  it('is not known while nobody has said one', () => {
    expect(knownBaseline(list.slice(0, 1))).toBeUndefined();
    expect(knownBaseline(list)?.id).toBe('hipaa');
  });
});
