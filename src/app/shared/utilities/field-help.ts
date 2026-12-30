/** Words that every description has and that explain nothing. */
const FILLER = new Set(
  (
    'a an the this that these your of to for from in on at by with and or is are be can will ' +
    'use used using set sets select selects enter enters provide specify specifies choose ' +
    'name number value field setting option options api service server database connection ' +
    'connect account it if as you user given'
  ).split(' ')
);
/** Said once for all of them on the page of the lookup keys. */
const EVERYWHERE = /^this can be a lookup key\.?$/i;

const wordsOf = (text: string): string[] =>
  text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const plain = (html: string): string =>
  (
    new DOMParser().parseFromString(html, 'text/html').body.textContent ?? ''
  ).trim();
/** "i.e.", "e.g." and a version number do not end a sentence. */
const sentences = (text: string): string[] =>
  text.split(/(?<!\b(?:i\.e|e\.g|etc|vs))(?<=[.!?])\s+(?=[\p{Lu}\d])/u);

/**
 * What the description of a field adds to its name. The descriptions come with
 * the service types, and many only say the name again: "The name of the database
 * user." below "Username".
 */
export function fieldHelp(description: string, label: string): string {
  const known = wordsOf(label).join(' ');
  const says = (word: string) =>
    !FILLER.has(word) &&
    !known.includes(word) &&
    !(word.length > 4 && known.includes(word.slice(0, -1)));
  return sentences(plain(description))
    .filter(s => !EVERYWHERE.test(s) && wordsOf(s).some(says))
    .join(' ');
}
