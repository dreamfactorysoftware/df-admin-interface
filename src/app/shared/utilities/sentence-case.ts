/** Names, which keep their capital inside a sentence. */
const NAMES = new Set([
  'Authorization',
  'Bitbucket',
  'Entra',
  'Google',
  'Mailgun',
  'Salesforce',
  'Trino',
]);

/** Abbreviations some labels write as a word. */
const ABBREVIATIONS: Record<string, string> = {
  api: 'API',
  id: 'ID',
  reg: 'registration',
  scm: 'SCM',
  uri: 'URI',
  url: 'URL',
};

/**
 * The labels of a service type's fields come from the server in several
 * styles. "Storage Service Id" reads "Storage service ID" here; names and
 * abbreviations (GitHub, WSDL, OAuth2) stay as they are.
 */
export function sentenceCase(label: string): string {
  return label.replace(/\s+/g, ' ').replace(/[\w.]+/g, (word, at: number) => {
    if (!/^[A-Z][a-z]+$/.test(word)) return word;
    const lower = word.toLowerCase();
    if (ABBREVIATIONS[lower]) return ABBREVIATIONS[lower];
    return at === 0 || NAMES.has(word) ? word : lower;
  });
}

/** A label inside a sentence: "Base URL" as "base URL". */
export function insideSentence(label: string): string {
  const first = label.match(/^[A-Z][a-z]+(?!\w)/)?.[0];
  return first && !NAMES.has(first)
    ? first.toLowerCase() + label.slice(first.length)
    : label;
}
