import * as fs from 'fs';
import * as path from 'path';

/**
 * No sentence with a hole: every `{{name}}` of a translation is given where
 * the text is asked for. Looks at each call with a literal key.
 */
const APP_DIR = path.resolve(__dirname, '../..');
const I18N_DIR = path.resolve(APP_DIR, '../assets/i18n');

type Texts = { [key: string]: string | Texts };
const readJson = (file: string): Texts =>
  JSON.parse(fs.readFileSync(file, 'utf8'));

/** Full key -> its text. */
const TEXTS = new Map<string, string>();
const collect = (texts: Texts, prefix: string): void => {
  for (const [key, value] of Object.entries(texts)) {
    if (typeof value === 'string') TEXTS.set(prefix + key, value);
    else collect(value, `${prefix}${key}.`);
  }
};
collect(readJson(path.join(I18N_DIR, 'en.json')), '');
for (const entry of fs.readdirSync(I18N_DIR, { withFileTypes: true })) {
  if (entry.isDirectory()) {
    const file = path.join(I18N_DIR, entry.name, 'en.json');
    collect(readJson(file), `${entry.name}.`);
  }
}

/** The names in a text; one with a dot is another text. */
const paramsOf = (text: string): string[] =>
  Array.from(text.matchAll(/{{\s*([\w-]+)\s*}}/g), match => match[1]);

const sources = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return sources(file);
    return /\.(html|ts)$/.test(entry.name) && !entry.name.endsWith('.spec.ts')
      ? [file]
      : [];
  });
const FILES = sources(APP_DIR).map(file => ({
  name: path.relative(APP_DIR, file),
  source: fs
    .readFileSync(file, 'utf8')
    .replace(/(^|\s)\/\/.*$/gm, '')
    .replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\//g, ''),
}));

/** The names in the object that begins at `start`; null where they cannot be
 *  told from the source: a spread, or no literal at all. */
function givenAt(source: string, start: number): string[] | null {
  if (source[start] !== '{') return null;
  const names: string[] = [];
  let depth = 0;
  let quote = '';
  let part = '';
  const add = () => {
    const name = /^\s*(\.\.\.|['"]?([\w-]+)['"]?\s*(?::|$))/.exec(part);
    if (name) names.push(name[2] ?? '...');
    part = '';
  };
  for (let i = start; i < source.length; i++) {
    const c = source[i];
    if (quote) {
      if (c === quote && source[i - 1] !== '\\') quote = '';
    } else if (/['"`]/.test(c)) {
      quote = c;
    } else if (/[{[(]/.test(c)) {
      if (++depth === 1) continue;
    } else if (/[}\])]/.test(c)) {
      if (--depth === 0) {
        add();
        return names.includes('...') ? null : names;
      }
    } else if (c === ',' && depth === 1) {
      add();
      continue;
    }
    part += c;
  }
  return null;
}

/** Texts a literal can mean: whole, or without the scope a page reads in. */
const meant = (key: string): string[] =>
  TEXTS.has(key)
    ? [TEXTS.get(key) as string]
    : [...TEXTS].filter(([k]) => k.endsWith(`.${key}`)).map(([, text]) => text);

describe('i18n parameters', () => {
  it('every text gets what it asks for', () => {
    const holes = new Set<string>();
    let checked = 0;
    const check = (key: string, given: string[] | null, name: string) => {
      const texts = meant(key);
      if (!given || !texts.length) return;
      checked++;
      const missing = texts.map(text =>
        paramsOf(text).filter(param => !given.includes(param))
      );
      if (missing.every(({ length }) => length)) {
        holes.add(`${key}: ${missing[0].join(', ')}  (${name})`);
      }
    };
    const piped =
      /(\+\s*)?(['"])([A-Za-z][\w.-]*)\2\s*\|\s*transloco\b\s*(:\s*)?/g;
    const asked =
      /\b(?:t|translate)\(\s*(['"])([A-Za-z][\w.-]*\.[\w.-]+)\1\s*(,\s*|\))/g;
    for (const { name, source } of FILES) {
      for (const match of source.matchAll(piped)) {
        const end = (match.index ?? 0) + match[0].length;
        if (match[1]) continue;
        check(match[3], match[4] ? givenAt(source, end) : [], name);
      }
      for (const match of source.matchAll(asked)) {
        const end = (match.index ?? 0) + match[0].length;
        check(match[2], match[3] === ')' ? [] : givenAt(source, end), name);
      }
    }
    expect(checked).toBeGreaterThan(1000);
    expect([...holes]).toEqual([]);
  });

  it('no text asks for a name that the app does not know', () => {
    const known = new Set(
      FILES.flatMap(({ source }) => source.match(/[\w-]+/g) ?? [])
    );
    const strange = [...TEXTS].flatMap(([key, text]) =>
      paramsOf(text)
        .filter(name => !known.has(name))
        .map(name => `${key}: ${name}`)
    );
    expect(strange).toEqual([]);
  });
});
