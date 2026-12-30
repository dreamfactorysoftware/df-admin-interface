import { runsIn, runsTogether } from './runs';

describe('procedures and functions of a role', () => {
  it.each([
    [['_proc/close_month', '_proc/add_rate/*', '_func/rate'], 3],
    [['_proc/close_month', '_PROC/Close_Month/*'], 1],
    [['_proc/*'], 'procedures'],
    [['/_proc/'], 'procedures'],
    [['_proc/close_month', '_proc/*'], 'procedures'],
    [['_func/*'], 'functions'],
    [['_func/*', '_proc/*'], 'both'],
    [['_table/orders/*', '_proc', '_schema/*'], 0],
  ])('%j gives %j', (lines, runs) => {
    expect(runsIn(lines)).toBe(runs);
  });

  it('adds up numbers, and says none where one API gives all of its own', () => {
    expect(runsTogether([])).toBe(0);
    expect(runsTogether([2, 0, 3])).toBe(5);
    expect(runsTogether([0, 'procedures'])).toBe('procedures');
    expect(runsTogether([2, 'procedures'])).toBe('some');
    expect(runsTogether(['functions', 'functions'])).toBe('some');
  });
});
