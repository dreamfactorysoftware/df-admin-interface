import { isChunkLoadError, reloadOnce } from './chunk-error.handler';

describe('chunk errors', () => {
  beforeEach(() => sessionStorage.clear());

  it('knows a missing file from other errors', () => {
    expect(isChunkLoadError({ name: 'ChunkLoadError' })).toBe(true);
    expect(isChunkLoadError(new Error('Loading chunk 12 failed.'))).toBe(true);
    expect(isChunkLoadError(new Error('boom'))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
  });

  it('prepares the address and reloads, once per window', () => {
    // jsdom reports the reload as not implemented.
    jest.spyOn(console, 'error').mockImplementation();
    const prepare = jest.fn();
    expect(reloadOnce(prepare)).toBe(true);
    expect(reloadOnce(prepare)).toBe(false);
    expect(prepare).toHaveBeenCalledTimes(1);
  });
});
