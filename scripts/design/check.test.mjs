// node --test scripts/design/check.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'check.mjs'
);
const made = [];
after(() =>
  made.forEach(dir => fs.rmSync(dir, { recursive: true, force: true }))
);

/** Runs the check on a tree of these files only. */
function check(files, ...options) {
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'design-'));
  made.push(src);
  const all = {
    'styles/_tokens.scss':
      ':root { --df-gap-item: 16px; --df-control: 36px; --df-text: #141414; }',
    ...files,
  };
  for (const [name, text] of Object.entries(all)) {
    const file = path.join(src, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [script, '--src', src, ...options],
    { encoding: 'utf8' }
  );
  assert.equal(stderr, '');
  return { status, stdout };
}
const style = rule => ({ 'app/a.component.scss': `.a {\n  ${rule}\n}\n` });

for (const [kind, rule] of [
  ['space', 'padding: 14px;'],
  ['space', 'gap: 2px;'],
  ['line', 'border: 3px solid var(--df-text);'],
  ['line', 'border: 1px solid #ccc;'],
  ['line', 'box-shadow: 0 2px 8px var(--df-text);'],
  ['corner', 'border-radius: 6px;'],
  ['height', 'height: 40px;'],
  ['width', 'max-width: 800px;'],
  ['type', 'font-size: 14px;'],
  ['type', 'line-height: 1.4;'],
  ['screen', '@media (max-width: 700px) { color: red; }'],
  ['role', 'color: var(--df-txet);'],
])
  test(`refuses ${kind}: ${rule}`, () => {
    const { status, stdout } = check(style(rule));
    assert.equal(status, 1);
    assert.match(
      stdout,
      new RegExp(`src/app/a\\.component\\.scss:2 .*\\n +${kind}: `)
    );
    assert.match(stdout, /Design check: 1 refused/);
  });

for (const rule of [
  'padding: 0 var(--df-gap-item);',
  'border-bottom: 1px solid var(--df-text);',
  'box-shadow: inset 0 -2px var(--df-text);',
  'height: calc(var(--df-control) - 2px);',
  'width: 16px;',
  'margin-left: 0.3em;',
  'color: var(--df-not-given, inherit);',
])
  test(`lets through: ${rule}`, () => {
    const { status, stdout } = check(style(rule));
    assert.equal(status, 0, stdout);
  });

test('refuses a drawing where a word belongs, also one that is chosen', () => {
  const { status, stdout } = check({
    'app/a.component.html':
      '<mat-icon svgIcon="search"></mat-icon>\n' +
      '<mat-icon svgIcon="refresh"></mat-icon>\n' +
      `<mat-icon [svgIcon]="open ? 'close' : 'edit'"></mat-icon>\n`,
  });
  assert.equal(status, 1);
  assert.match(stdout, /svgIcon: refresh/);
  assert.match(stdout, /svgIcon: edit/);
  assert.match(stdout, /2 refused/);
});

test('sees styles written in a component', () => {
  const { status, stdout } = check({
    'app/a.component.ts':
      'const a = {\n  styles: [`\n    p { margin: 9px; }\n  `],\n};\n',
  });
  assert.equal(status, 1);
  assert.match(stdout, /a\.component\.ts:3 {2}margin: 9px/);
});

test('an exception says why, on the line or directly above it', () => {
  const said = [
    'width: 1px;\n  /* design: the logo is a picture */\n  height: 40px;',
    'height: 40px; /* design: the logo is a picture */',
  ];
  for (const rule of said) {
    assert.equal(check(style(rule)).status, 0);
    assert.match(
      check(style(rule), '--exceptions').stdout,
      /height: 40px {2}\(the logo is a picture\)\n\n1 exceptions/
    );
  }
});

test('an exception without a real reason does not count', () => {
  const { status, stdout } = check(style('height: 40px; /* design: logo */'));
  assert.equal(status, 1);
  assert.match(stdout, /needs its reason/);
});

test('the reason of one line does not cover the next one', () => {
  const { status } = check(
    style('height: 40px; /* design: the logo is a picture */\n  padding: 14px;')
  );
  assert.equal(status, 1);
});
