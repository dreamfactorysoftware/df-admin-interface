import { Got, arrivedAs, arrivesAs, gotOf, wayOf } from './what-arrives';

const COVERED: Got = { way: 'covered', waits: false };
const NOTHING: Got = { way: 'nothing', waits: false };

describe('what arrives of a column', () => {
  it.each([
    [{ gets: 'real' }, 'stored'],
    [{ gets: 'covered', format: 'token' }, 'covered'],
    [{ gets: 'masked', format: 'year' }, 'covered'],
    [{ gets: 'format:null' }, 'nothing'],
    [{ gets: 'masked', format: 'nothing', example: '***' }, 'nothing'],
    [{ gets: 'held', format: 'held', example: null }, 'nothing'],
    [{ gets: 'covered', format: 'redact', example: '••••' }, 'covered'],
    [{ gets: 'covered', format: 'redact' }, 'covered'],
    [{ gets: 'format:redact', format: 'redact', example: '••••' }, 'covered'],
    [{ gets: 'format:redact', format: 'redact', example: null }, 'nothing'],
    // Of a number no dots can be shown.
    [{ gets: 'covered', format: 'redact', example: null }, 'nothing'],
    // An id has another number in its place: that is a way to be covered.
    [{ gets: 'held', format: 'number', example: '-48213' }, 'covered'],
    [{ gets: 'format:nothing', format: 'number' }, 'covered'],
  ])('is one of three: %p is %s', (said, way) => {
    expect(wayOf(said)).toBe(way);
  });

  it('waits only while nobody has chosen', () => {
    expect(gotOf({ gets: 'held', format: 'held' }).waits).toBe(true);
    expect(gotOf({ gets: 'format:nothing', format: 'held' }).waits).toBe(false);
  });

  it('shows an example the way a real answer is shown', () => {
    expect(
      arrivesAs({ gets: 'covered', format: 'token', example: 'EMAIL_0f3a12' })
        .as
    ).toBe('covered');
    expect(arrivedAs('EMAIL_0f3a12', COVERED).as).toBe('covered');
    expect(arrivesAs({ gets: 'format:null', example: null })).toEqual({
      as: 'nothing',
    });
    expect(arrivedAs(null, NOTHING)).toMatchObject({ as: 'nothing' });
  });

  it('never shows a value where nothing was chosen', () => {
    for (const value of [null, '', '***']) {
      expect(arrivedAs(value, NOTHING).as).toBe('nothing');
    }
  });

  it.each([
    ['••••', 'covered'],
    ['1980-••-••', 'part'],
    ['••••6789', 'part'],
    [-48213, 'covered'],
    ['***', 'nothing'],
    [null, 'nothing'],
  ])('reads %p from an answer that only says it is not as stored', (v, as) => {
    expect(arrivedAs(v, true).as).toBe(as);
  });

  it('keeps an empty field apart from one that was left out', () => {
    expect(arrivedAs(null, false)).toEqual({ as: 'empty', text: 'null' });
    expect(arrivedAs(null, COVERED)).toEqual({ as: 'empty', text: 'null' });
    expect(arrivedAs('open', false)).toEqual({ as: 'text', text: 'open' });
  });
});
