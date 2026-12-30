#!/usr/bin/env node
// Lists every declaration of space, line, corner, size and breakpoint in the sources.
// Plain node, read-only.
//   node measure.mjs                     summary: counts by property and by value
//   node measure.mjs --list              one line each: file:line  kind  selector  property: value
//   node measure.mjs --list --kind line  only one kind: space line corner height width type breakpoint
//   node measure.mjs --list --prop gap --value 6px --file adf-roles
//   node measure.mjs --json              everything as JSON
//   node measure.mjs --src <folder>      default: src of this repository
// 1rem is 10px here (html font-size 62.5%), so 1.6rem and 16px count as the same value.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const arg = process.argv.slice(2);
const opt = n => {
  const i = arg.indexOf('--' + n);
  return i < 0 ? null : arg[i + 1];
};
const has = n => arg.includes('--' + n);
const src = path.resolve(
  opt('src') ??
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../../src')
);

const SPACE =
  /^(padding|margin)(-(top|right|bottom|left|inline|block)(-(start|end))?)?$|^(row-|column-|grid-)?gap$|^border-spacing$/;
const LINE =
  /^border(-(top|right|bottom|left|inline|block)(-(start|end))?)?(-(width|style|color))?$|^outline(-(width|offset|style|color))?$|^box-shadow$|^column-rule$/;
const CORNER =
  /^border(-(top|bottom|start|end)-(left|right|start|end))?-radius$/;
const HEIGHT = /^(min-|max-)?(height|block-size)$/;
const WIDTH = /^(min-|max-)?(width|inline-size)$|^flex-basis$/;
const TYPE = /^(font|font-size|line-height|letter-spacing)$/;
const VAR = /^--/;
// Custom properties of ours or Material's that only hold a colour are not space or line.
const COLOUR = /-(color|bg|text|fg)$|^--df-(cover|draft)-edge$/;
const kindOf = p =>
  VAR.test(p) && COLOUR.test(p)
    ? null
    : CORNER.test(p)
      ? 'corner'
      : SPACE.test(p)
        ? 'space'
        : LINE.test(p)
          ? 'line'
          : HEIGHT.test(p)
            ? 'height'
            : WIDTH.test(p)
              ? 'width'
              : TYPE.test(p)
                ? 'type'
                : VAR.test(p) && /space|gap|pad|inset|edge/.test(p)
                  ? 'space'
                  : VAR.test(p) && /border|outline|hairline/.test(p)
                    ? 'line'
                    : VAR.test(p) && /radius|shape/.test(p)
                      ? 'corner'
                      : VAR.test(p) && /height/.test(p)
                        ? 'height'
                        : VAR.test(p) && /width/.test(p)
                          ? 'width'
                          : null;

const files = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const f = path.join(d, e.name);
    if (e.isDirectory()) {
      if (!/^(node_modules|assets)$/.test(e.name)) walk(f);
    } else if (
      /\.(scss|css|html|ts)$/.test(e.name) &&
      !/\.(spec|stories)\.ts$/.test(e.name)
    )
      files.push(f);
  }
})(src);

const out = [];
const norm = v =>
  v
    .replace(/\s+/g, ' ')
    .replace(/(-?\d*\.?\d+)rem\b/g, (_, n) => +(n * 10).toFixed(2) + 'px')
    .trim();
const lineAt = (t, i) => {
  let n = 1;
  for (let k = 0; k < i; k++) if (t.charCodeAt(k) === 10) n++;
  return n;
};

// Keeps length and line breaks, so that positions stay true.
function blank(css) {
  let r = '',
    i = 0,
    q = null;
  while (i < css.length) {
    const c = css[i],
      d = css[i + 1];
    if (q) {
      r += c;
      if (c === '\\') {
        r += d ?? '';
        i++;
      } else if (c === q) q = null;
      i++;
      continue;
    }
    if (c === '"' || c === "'") {
      q = c;
      r += c;
      i++;
      continue;
    }
    if (c === '/' && d === '*') {
      let e = css.indexOf('*/', i + 2);
      e = e < 0 ? css.length : e + 2;
      r += css.slice(i, e).replace(/[^\n]/g, ' ');
      i = e;
      continue;
    }
    if (c === '/' && d === '/' && css[i - 1] !== ':') {
      let e = css.indexOf('\n', i);
      if (e < 0) e = css.length;
      r += ' '.repeat(e - i);
      i = e;
      continue;
    }
    r += c;
    i++;
  }
  return r;
}

function add(file, line, sel, prop, value, origin) {
  const kind = kindOf(prop);
  if (kind)
    out.push({
      file,
      line,
      kind,
      sel,
      prop,
      value: norm(value),
      raw: value.replace(/\s+/g, ' ').trim(),
      origin,
    });
}
function media(file, line, text, origin) {
  for (const m of text.matchAll(
    /\((min|max)-(width|height|inline-size)\s*:\s*([^)]+)\)/g
  ))
    out.push({
      file,
      line,
      kind: 'breakpoint',
      sel: '',
      prop: `${m[1]}-${m[2]}`,
      value: norm(m[3]),
      raw: m[3],
      origin,
    });
  for (const m of text.matchAll(
    /\((width|inline-size)\s*([<>]=?)\s*([^)]+)\)/g
  ))
    out.push({
      file,
      line,
      kind: 'breakpoint',
      sel: '',
      prop: `${m[1]} ${m[2]}`,
      value: norm(m[3]),
      raw: m[3],
      origin,
    });
}

function css(text, file, base, origin) {
  const t = blank(text),
    stack = [];
  let start = 0,
    depth = 0,
    brace = 0,
    line = base,
    startLine = base;
  const seen = (a, b) => {
    let n = 0;
    for (let k = a; k < b; k++) if (t.charCodeAt(k) === 10) n++;
    return n;
  };
  const chunk = end => {
    const s = t.slice(start, end),
      lead = s.length - s.trimStart().length;
    return { s: s.trim(), line: startLine + seen(start, start + lead) };
  };
  const decl = end => {
    const { s, line: l } = chunk(end);
    const m = /^(\$?[-\w]+)\s*:\s*([\s\S]+)$/.exec(s);
    if (m)
      add(
        file,
        l,
        stack.join(' '),
        m[1],
        m[2].replace(/\s*!important/, ' !important'),
        origin
      );
    else if (s.startsWith('@include')) media(file, l, s, origin);
  };
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === '\n') line++;
    if (c === '"' || c === "'") {
      const e = t.indexOf(c, i + 1);
      if (e > 0) {
        line += seen(i, e);
        i = e;
      }
      continue;
    }
    if (c === '#' && t[i + 1] === '{') {
      brace++;
      i++;
      continue;
    }
    if (c === '}' && brace) {
      brace--;
      continue;
    }
    if (c === '(') depth++;
    else if (c === ')') depth--;
    if (depth > 0) continue;
    if (c === ';') {
      decl(i);
      start = i + 1;
      startLine = line;
    } else if (c === '{') {
      const { s, line: l } = chunk(i);
      if (/^@(media|container)/.test(s)) media(file, l, s, origin);
      stack.push(s.replace(/\s+/g, ' '));
      start = i + 1;
      startLine = line;
    } else if (c === '}') {
      decl(i);
      stack.pop();
      start = i + 1;
      startLine = line;
    }
  }
}

function markup(text, file, base) {
  for (const m of text.matchAll(/\sstyle="([^"]*)"/g))
    css(m[1] + ';', file, base + lineAt(text, m.index) - 1, 'inline');
  for (const m of text.matchAll(/\[style\.([-\w]+)(?:\.(\w+|%))?\]="([^"]*)"/g))
    add(
      file,
      base + lineAt(text, m.index) - 1,
      '',
      m[1],
      `{${m[3].trim()}}${m[2] ?? ''}`,
      'binding'
    );
}

for (const f of files) {
  const text = fs.readFileSync(f, 'utf8'),
    rel = path.relative(src, f);
  if (/\.s?css$/.test(f)) {
    css(text, rel, 1, 'sheet');
    continue;
  }
  if (f.endsWith('.html')) {
    markup(text, rel, 1);
    continue;
  }
  for (const m of text.matchAll(/\bstyles\s*:\s*(\[)?\s*/g)) {
    let i = m.index + m[0].length;
    for (;;) {
      const q = text[i];
      if (q !== '`' && q !== "'" && q !== '"') break;
      let e = i + 1;
      while (e < text.length && text[e] !== q) e += text[e] === '\\' ? 2 : 1;
      css(text.slice(i + 1, e), rel, lineAt(text, i), 'component');
      i = e + 1;
      while (/[\s,]/.test(text[i] ?? '')) i++;
      if (!m[1]) break;
    }
  }
  for (const m of text.matchAll(/\btemplate\s*:\s*`((?:\\.|[^`\\])*)`/g))
    markup(m[1], rel, lineAt(text, m.index + m[0].indexOf('`')));
  // Sizes that script hands over, such as MatDialog.open({ width: '600px' }), and media queries in script.
  for (const m of text.matchAll(
    /\b(width|height|minWidth|maxWidth|minHeight|maxHeight)\s*:\s*(['"])([^'"\n]*(?:px|vw|vh|rem|%|\))[^'"\n]*)\2/g
  ))
    add(
      rel,
      lineAt(text, m.index),
      '',
      m[1].replace(/[A-Z]/g, c => '-' + c.toLowerCase()),
      m[3],
      'script'
    );
  for (const m of text.matchAll(/(['"`])(\((?:min|max)-width[^'"`]*)\1/g))
    media(rel, lineAt(text, m.index), m[2], 'script');
}

const pick = out.filter(
  r =>
    (!opt('kind') || r.kind === opt('kind')) &&
    (!opt('prop') || r.prop === opt('prop')) &&
    (!opt('value') || r.value === opt('value')) &&
    (!opt('file') || r.file.includes(opt('file')))
);

if (has('json')) console.log(JSON.stringify(pick));
else if (has('list'))
  for (const r of pick)
    console.log(
      `${r.file}:${r.line}\t${r.kind}\t${r.sel}\t${r.prop}: ${r.raw}`
    );
else {
  const count = (rows, key) => {
    const m = new Map();
    for (const r of rows)
      for (const k of [key(r)].flat()) m.set(k, (m.get(k) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]);
  };
  const show = (rows, n = 400) =>
    rows
      .slice(0, n)
      .map(([k, c]) => `${k} ×${c}`)
      .join(', ') + (rows.length > n ? ` … and ${rows.length - n} more` : '');
  const of = k => pick.filter(r => r.kind === k);
  // Values of a shorthand are counted one by one: "8px 12px" is one 8px and one 12px.
  const parts = v => {
    const r = [];
    let d = 0,
      w = '';
    for (const c of v.replace(' !important', '')) {
      if (c === '(') d++;
      if (c === ')') d--;
      if (c === ' ' && !d) {
        r.push(w);
        w = '';
      } else w += c;
    }
    return [...r, w].filter(Boolean);
  };
  console.log(
    `${files.length} files, ${new Set(pick.map(r => r.file)).size} with such declarations, ${pick.length} declarations`
  );
  console.log('by origin: ' + show(count(pick, r => r.origin)));
  for (const k of [
    'space',
    'line',
    'corner',
    'height',
    'width',
    'type',
    'breakpoint',
  ]) {
    const rows = of(k);
    if (!rows.length) continue;
    console.log(
      `\n== ${k}: ${rows.length}\n by property: ${show(count(rows, r => r.prop))}`
    );
    const vals = count(rows, r => (k === 'space' ? parts(r.value) : r.value));
    console.log(` by value (${vals.length} different): ${show(vals, 70)}`);
    if (k === 'space') {
      const all = rows.flatMap(r => parts(r.value));
      const px = all
        .map(v => (/^-?[\d.]+px$/.test(v) ? parseFloat(v) : null))
        .filter(v => v);
      console.log(
        ` tokens ${all.filter(v => /^var\(--df-space/.test(v)).length}, raw px ${px.length}, raw px off the 4px grid ${px.filter(v => v % 4).length}, written in rem ${rows.filter(r => /rem\b/.test(r.raw)).length} declarations`
      );
    }
    if (k === 'line') {
      const c = rows.filter(
        r => /^border/.test(r.prop) && /var\(--/.test(r.value)
      );
      console.log(
        ` colours of borders: ${show(count(c, r => (r.value.match(/var\((--[-\w]+)/g) ?? []).map(x => x.slice(4))))}`
      );
    }
    if (k !== 'breakpoint')
      for (const p of count(rows, r => r.prop).slice(0, 8))
        console.log(
          `   ${p[0]}: ${show(
            count(
              rows.filter(r => r.prop === p[0]),
              r => r.value
            ),
            14
          )}`
        );
  }
}
