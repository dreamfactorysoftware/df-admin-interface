import { TranslocoService } from '@ngneat/transloco';

/** A piece of a sentence. One with a slot can be pressed or marked. */
export interface Word {
  text: string;
  slot?: Slot;
}
export type Slot =
  | 'who'
  | 'what'
  | 'real'
  | 'covered'
  | 'open'
  | 'held'
  | 'rows'
  | 'limit'
  /** Below an opened sentence: what it is made from. */
  | 'role'
  | 'code';

type Filling = string | number | Word[];

/** Sentences of one language. A translation is one whole sentence with slots, so
 *  that a language can put them where it needs them. */
export interface Say {
  /** `n` picks the form for one or many: `key.one`, `key.other`. */
  (key: string, fill?: Record<string, Filling>, n?: number): Word[];
  text(key: string, fill?: Record<string, Filling>, n?: number): string;
  /** "names, mails and birth dates" */
  list(items: string[], either?: boolean): string;
  has(key: string): boolean;
}

const OPEN = '\uE000';
const CLOSE = '\uE001';

export const textOf = (words: Word[]): string =>
  words.map(({ text }) => text).join('');

/** `texts`: a flat map from key to sentence, with slots as `{{name}}`. */
export function sayIn(
  lang: string,
  text: (key: string) => string | undefined
): Say {
  const plural = new Intl.PluralRules(lang);
  const and = new Intl.ListFormat(lang, { type: 'conjunction' });
  const or = new Intl.ListFormat(lang, { type: 'disjunction' });
  const template = (key: string, n?: number): string =>
    (n === undefined
      ? text(key)
      : (text(`${key}.${plural.select(n)}`) ?? text(`${key}.other`))) ?? key;
  const say = (
    key: string,
    fill: Record<string, Filling> = {},
    n?: number
  ): Word[] =>
    template(key, n)
      .replace(/\{\{\s*(\w+)\s*\}\}/g, `${OPEN}$1${CLOSE}`)
      .split(OPEN)
      .flatMap((part, i): Word[] => {
        if (!i) return [{ text: part }];
        const [slot, rest] = part.split(CLOSE);
        const value = fill[slot] ?? '';
        return [
          ...(Array.isArray(value) ? value : [{ text: `${value}` }]),
          { text: rest },
        ];
      })
      .filter(({ text: one }) => one);
  return Object.assign(say, {
    text: (key: string, fill?: Record<string, Filling>, n?: number) =>
      textOf(say(key, fill, n)),
    list: (items: string[], either = false) =>
      (either ? or : and).format(items),
    has: (key: string) => text(key) !== undefined,
  });
}

/** The language of the page. The scope `rules` has to be loaded by the route. */
export function sayOf(transloco: TranslocoService): Say {
  const lang = transloco.getActiveLang();
  const texts = transloco.getTranslation(lang);
  return sayIn(lang, key => texts[key] as string | undefined);
}
