import { aCaller } from '../shared/calls/calls-testing';
import { findKey } from './find-key';

const PORTAL = 'ab12'.repeat(16);
const BATCH = 'cd34'.repeat(16);

describe('findKey', () => {
  const keys = [
    aCaller({ keyId: 1, name: 'Branch portal', apiKey: PORTAL }),
    aCaller({ keyId: 2, name: 'Batch', apiKey: BATCH }),
  ];
  const ids = (text: string) => {
    const { by, keys: found } = findKey(text, keys);
    return [by, ...found.map(({ keyId }) => keyId)];
  };

  it.each([
    [PORTAL],
    [`X-DreamFactory-API-Key: ${PORTAL}`],
    [`help!! this is out: ${PORTAL} (posted 20:10)`],
    [`https://api.example.org/api/v2/x?api_key=${PORTAL}&limit=1`],
  ])('finds a whole key in %s', text =>
    expect(ids(text)).toEqual(['whole', 1])
  );

  it('finds a key by how it begins, also where it was shortened', () => {
    expect(ids('ab12a')).toEqual(['part', 1]);
    expect(ids('AB12ab12…')).toEqual(['part', 1]);
    expect(ids('ab12ab12...')).toEqual(['part', 1]);
  });

  it('finds a key by its name', () => {
    expect(ids('portal')).toEqual(['name', 1]);
    expect(ids('ba')).toEqual(['name', 2]);
  });

  it('tells a key that nobody here has from any other text', () => {
    const other = 'ef56'.repeat(16);
    expect(findKey(`key ${other}`, keys)).toEqual({
      by: 'none',
      keys: [],
      unknown: other,
    });
    expect(findKey('the dashboard of last year', keys).unknown).toBeUndefined();
    expect(findKey('  ', keys)).toEqual({ by: 'none', keys: [] });
  });
});
