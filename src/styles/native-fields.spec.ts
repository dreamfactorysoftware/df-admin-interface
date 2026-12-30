import { execFileSync } from 'child_process';
import { join } from 'path';

// The compiler does not run where a browser is imitated, so node runs it.
const css = execFileSync(
  process.execPath,
  [
    '-p',
    `require('sass').compile(${JSON.stringify(join(__dirname, '_base.scss'))}).css`,
  ],
  { encoding: 'utf8' }
);

/** The rule of exactly this selector, without its line breaks. */
const rule = (selector: string): string =>
  css
    .slice(css.indexOf(`${selector} {`))
    .split('}')[0]
    .replace(/\s+/g, ' ');

describe('the fields of the browser', () => {
  it('are as high and as wide as those of Material', () => {
    expect(
      rule('.df-input,\n.df-field > :is(input, select, textarea)')
    ).toMatch(/width: 100%;.*height: var\(--df-control\)/);
  });

  it('show a wrong entry, and what a list is', () => {
    expect(
      rule('.df-field > :is(input, select, textarea)[aria-invalid=true]')
    ).toContain('border-color: var(--df-danger)');
    expect(rule('select.df-input,\n.df-field > select')).toContain(
      'appearance: none'
    );
  });
});
