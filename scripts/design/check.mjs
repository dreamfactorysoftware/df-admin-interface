#!/usr/bin/env node
// Keeps the design system (docs/design-system.md): space, lines, corners, heights,
// widths, letters and screen sizes come from the roles in src/styles, and a word
// stands where no drawing is meant. Reads only; no dependencies.
//   node scripts/design/check.mjs                refuses every value without a role
//   node scripts/design/check.mjs --exceptions   lists the exceptions with their reasons
//   --src <folder>                               another tree, for the test
// An exception stands on the line or directly above it:  /* design: why this one differs */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const arg = process.argv.slice(2);
const opt = n => {
  const i = arg.indexOf('--' + n);
  return i < 0 ? null : arg[i + 1];
};
const src = path.resolve(opt('src') ?? path.join(here, '../../src'));
const rows = JSON.parse(
  execFileSync(
    process.execPath,
    [path.join(here, 'measure.mjs'), '--json', '--src', src],
    { maxBuffer: 1 << 28 }
  )
);

// The places where the roles themselves are written.
const HOME =
  /^(styles\/_(tokens|phosphor|screens|drawings)\.scss|app\/shared\/constants\/dialog\.ts)$/;
const COLOURS =
  /^--df-(border|border-strong|text|danger|draft-edge|cover-edge|radius|radius-sm|shadow-overlay)$/;
const px = v => [...v.matchAll(/(?<![\w.-])-?(\d*\.?\d+)px/g)].map(m => +m[1]);

// The line of a frame counts into its control, so a role less that line is one.
const FRAME = /(calc\(var\(--df-[\w-]+\)) - [12]px\)/g;

function wrong(r) {
  const v = r.value.replace(/ ?!important/, '').replace(FRAME, '$1)');
  const n = px(v).filter(x => x > 0);
  switch (r.kind) {
    case 'space':
      return n.length
        ? [
            'space',
            'Use --df-gap-word, -control, -item, -block, -section, --df-inset or --df-page-edge',
          ]
        : null;
    case 'line': {
      const bad = [...v.matchAll(/var\((--[\w-]+)/g)]
        .map(m => m[1])
        .filter(c => !COLOURS.test(c));
      if (bad.length || /#[0-9a-f]{3,8}\b|rgba?\(/i.test(v))
        return [
          'line',
          'Lines are --df-text, --df-border, --df-border-strong, --df-danger or --df-draft-edge',
        ];
      if (
        /shadow/.test(r.prop) &&
        v !== 'none' &&
        !/shadow-overlay/.test(v) &&
        !/^inset 0 -[12]px var\(--df-text\)$|^(inset )?0 0 0 1px var\(--df-(text|danger)\)$/.test(
          v
        )
      )
        return ['line', 'No shadows of its own'];
      return /offset/.test(r.prop) || n.every(x => x === 1 || x === 2)
        ? null
        : ['line', 'A line is 1px; 2px only for "here you are"'];
    }
    case 'corner':
      return n.length
        ? [
            'corner',
            'Use --df-radius-sm (controls), --df-radius (what floats) or 0',
          ]
        : null;
    case 'height':
      return n.some(x => x > 20 && x <= 60)
        ? [
            'height',
            'Use --df-control, --df-control-word, --df-row, --df-row-dense or --df-head',
          ]
        : null;
    case 'width':
      if (r.origin === 'script')
        return n.length || /rem|vw/.test(v)
          ? ['width', 'Dialogs take DF_DIALOG.small, .middle or .large']
          : null;
      return /^max-/.test(r.prop) &&
        (n.some(x => x >= 540 && x <= 1100) || /^\d{2,}ch$/.test(v))
        ? ['width', 'Text and forms end at --df-measure']
        : null;
    case 'type': {
      // Sizes in em grow with the letters around them; the tracking belongs to them.
      const raw =
        r.prop === 'letter-spacing'
          ? n.length
          : n.length ||
            (r.prop === 'line-height' &&
              !/^(0|1|normal|inherit|\d*\.?\d+em)$|var\(/.test(v));
      return raw
        ? [
            'type',
            'Use --df-type-label, -small, -note, -body, -lead, -section, -page, -sentence or -code',
          ]
        : null;
    }
    case 'drawing':
      return [
        'drawing',
        'Six stay: search, close, check, expand_more, chevron_right, more_vert. Write the word',
      ];
    case 'role':
      return [
        'role',
        'Nobody defines it; the roles are in src/styles/_tokens.scss',
      ];
    case 'breakpoint':
      return r.origin === 'script' && /^(599|959|1099)\.98px$/.test(v)
        ? null
        : [
            'screen',
            'Use the mixins of styles/screens: phone, narrow, beside, touch',
          ];
  }
}

// The drawings of the interface; everything else is said by its word.
const SIX = /^(search|close|check|expand_more|chevron_right|more_vert)$/;
function* sources(kind, dir = src) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, e.name);
    if (e.isDirectory()) yield* sources(kind, file);
    else if (kind.test(e.name) && !/\.spec\.ts$/.test(e.name)) yield file;
  }
}
function drawings() {
  const found = [];
  for (const file of sources(/\.(html|ts)$/)) {
    const all = fs.readFileSync(file, 'utf8');
    for (const m of all.matchAll(/(\[?)svgIcon\]?="([^"]*)"/g)) {
      const names = m[1]
        ? [...m[2].matchAll(/[?:]\s*'(\w+)'/g)].map(n => n[1])
        : [m[2]];
      for (const name of names)
        if (/^\w+$/.test(name) && !SIX.test(name))
          found.push({
            kind: 'drawing',
            file: path.relative(src, file),
            line: all.slice(0, m.index).split('\n').length,
            prop: 'svgIcon',
            raw: name,
            value: name,
            sel: '',
          });
    }
  }
  return found;
}

// A role that nobody defines draws nothing at all, and nobody is told.
function roles() {
  const used = [],
    defined = new Set();
  for (const file of sources(/\.(scss|css|html|ts)$/)) {
    const all = fs.readFileSync(file, 'utf8');
    for (const m of all.matchAll(
      /(--df-[\w-]+)['"]?\]?\s*[:=]|'(--df-[\w-]+)'/g
    ))
      defined.add(m[1] ?? m[2]);
    for (const m of all.matchAll(/var\(\s*(--df-[\w-]+)\s*(,)?/g))
      if (!m[2] && !m[1].endsWith('-'))
        used.push({
          kind: 'role',
          file: path.relative(src, file),
          line: all.slice(0, m.index).split('\n').length,
          prop: 'var',
          raw: m[1],
          value: m[1],
          sel: '',
        });
  }
  return used.filter(({ value }) => !defined.has(value));
}

const lines = new Map();
const text = f =>
  lines.get(f) ??
  lines.set(f, fs.readFileSync(path.join(src, f), 'utf8').split('\n')).get(f);
const REASON = /(?:\/\*|\/\/|<!--)\s*design:\s*(.*?)\s*(?:\*\/|-->|$)/;
// Same line, or a line above that holds nothing but the comment.
function reason(r) {
  const t = text(r.file),
    own = REASON.exec(t[r.line - 1] ?? ''),
    up = REASON.exec(t[r.line - 2] ?? '');
  return (
    own?.[1] ??
    (up && /^\s*(\/\*|\/\/|<!--)/.test(t[r.line - 2]) ? up[1] : null)
  );
}

const refused = [],
  excused = [];
for (const r of [...rows, ...drawings(), ...roles()]) {
  if ((r.kind !== 'role' && HOME.test(r.file)) || /@media print/.test(r.sel))
    continue;
  const w = wrong(r);
  if (!w) continue;
  const why = reason(r);
  if (why?.split(/\s+/).filter(Boolean).length >= 3) {
    excused.push({ ...r, why });
    continue;
  }
  refused.push({
    ...r,
    rule: w[0],
    say:
      why === null
        ? w[1]
        : 'An exception needs its reason in three words or more',
  });
}

if (arg.includes('--exceptions')) {
  for (const r of excused)
    console.log(`src/${r.file}:${r.line}  ${r.prop}: ${r.raw}  (${r.why})`);
  console.log(`\n${excused.length} exceptions`);
} else {
  for (const r of refused)
    console.log(
      `src/${r.file}:${r.line}  ${r.prop}: ${r.raw}\n    ${r.rule}: ${r.say}`
    );
  console.log(
    refused.length
      ? `\nDesign check: ${refused.length} refused. How to: docs/design-system.md`
      : `Design check: ok, ${excused.length} exceptions`
  );
  // No process.exit: it would cut off what a pipe has not read yet.
  process.exitCode = refused.length ? 1 : 0;
}
