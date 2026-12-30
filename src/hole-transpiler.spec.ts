import { DfHoleTranspiler } from './hole-transpiler';

describe('DfHoleTranspiler', () => {
  it('names what nobody gave, once', () => {
    const said = jest.spyOn(console, 'error').mockImplementation();
    const made = new DfHoleTranspiler();
    const read = (params?: object) =>
      made.transpile('{{who}} may not read {{ what }}.', params, {}, 'refused');
    expect(read({ who: 'Portal', what: 'claims' })).toBe(
      'Portal may not read claims.'
    );
    expect(said).not.toHaveBeenCalled();
    read({ who: 'Portal' });
    read({ who: 'Portal' });
    expect(said).toHaveBeenCalledTimes(1);
    expect(said.mock.calls[0][0]).toContain('what');
    said.mockRestore();
  });
});
