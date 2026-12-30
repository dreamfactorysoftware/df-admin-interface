const BAR = '••••••••';

/** A password in a text: where it stands. */
export interface Secret {
  from: number;
  to: number;
  /** Named by a word before it, not part of an address. */
  named: boolean;
}

const URLS = /\b([a-z][\w+.-]*):\/\/[^\s/:@?]+:(\S+)/gi;
const ORACLE = /\boracle:thin:([^/@\s]*)\/([^@\s]+)(?=@)/gi;
/** Password=...; DB_PASSWORD: ... */
const MARKED =
  /(?<![a-z0-9])(?:password|passwd|passphrase|pass|pwd|pw|secret|token)[ \t]*[=:][ \t]*/gi;
/** "password x", "the password is x" */
const SPOKEN =
  /(?<![\w-])(?:password|passwd|passphrase|pass|pwd|pw)[ \t]+(is[ \t]+|->[ \t]*)?/gi;
/** What follows the word where nobody names a password. */
const NO_PASSWORD =
  /^(?:is|are|was|were|will|has|have|had|can|must|should|a|an|the|to|of|on|in|at|for|from|by|via|with|without|and|or|not|no|you|your|we|our|my|i|it|its|this|that|here|there|below|above|later|soon|separately|follows|comes|sent|required|wrong|correct|incorrect|missing|expired|changed?|reset|policy|policies|rules?|length|strength|field|forgotten|manager|protected|protection|user|username|login|host|hostname|server|port|database|db|name|schema|password)$/i;
/** Another setting beside it: this is about a connection. */
const SETTING =
  /(?<![\w-])(?:port[ \t]*[=:]?[ \t]*\d+|(?:host(?:name)?|server|user(?:name)?|login|database|db|dbname)(?:[ \t]*[=:][ \t]*|[ \t]+(?:is[ \t]+)?)(?!password|pass\b|pwd|pw\b)[\w.])/i;

/** Up to the end of the value: a comma or a semicolon is part of it, unless
 *  the next setting or nothing follows. */
function valueEnd(text: string, from: number, ado = false): number {
  const rest = text.slice(from);
  const quoted = /^("[^"\n]*"|'(?:\\.|[^'\\\n])*'|\{[^}\n]*\})/.exec(rest)?.[0];
  if (quoted) return from + quoted.length;
  if (ado) {
    // Password=two words;Database=...
    const segment = /^[^;\n]*(?=;)/.exec(rest)?.[0];
    if (segment && !/=\S*\s+\S*=|\s\w+\s*=/.test(segment)) {
      return from + segment.trimEnd().length;
    }
  }
  const word = /^\S*/.exec(rest)?.[0] ?? '';
  const cut = word.search(/[;,&](?:[\w .-]+[=:]|$)/);
  return from + (cut < 0 ? word.length : cut);
}

/** Every password in what somebody types or pastes. What is covered and what
 *  a connection is read from are the same places. */
export function secretsIn(text: string): Secret[] {
  const found: Secret[] = [];
  const add = (from: number, to: number, named: boolean) => {
    if (to > from && !found.some(one => from < one.to && one.from < to)) {
      found.push({ from, to, named });
    }
  };
  for (const match of text.matchAll(URLS)) {
    const [whole, scheme, rest] = match;
    // A page at a port: an "@" further on belongs to its path.
    if (/^https?$/i.test(scheme) && /^\d+(?:\/|$)/.test(rest)) continue;
    // The settings behind the address have names of their own.
    const settings = rest.search(/[?;][\w ]+=/);
    const address = settings < 0 ? rest : rest.slice(0, settings);
    const at = address.lastIndexOf('@');
    // Without its end yet: "host:8080/path" has a port there.
    const end =
      at >= 0 ? at : /^\d*(?:[/?#,;.)]|$)/.test(address) ? 0 : address.length;
    const from = match.index! + whole.length - rest.length;
    add(from, from + end, false);
  }
  for (const match of text.matchAll(ORACLE)) {
    const to = match.index! + match[0].length;
    add(to - match[2].length, to, false);
  }
  for (const match of text.matchAll(MARKED)) {
    const from = match.index! + match[0].length;
    add(from, valueEnd(text, from, match[0].includes('=')), true);
  }
  const beside = SETTING.test(text);
  for (const match of text.matchAll(SPOKEN)) {
    const from = match.index! + match[0].length;
    let to = valueEnd(text, from);
    // The stop of the sentence.
    if (match[1] && text[to - 1] === '.') to--;
    const value = text.slice(from, to);
    if (!value || NO_PASSWORD.test(value.replace(/[.,;:!?]+$/, ''))) continue;
    const looksLikeOne =
      /[a-z]/i.test(value) && /[\d•]|[^\w\s].*\w/.test(value);
    if (match[1] || beside || looksLikeOne || value.startsWith(BAR)) {
      add(from, to, true);
    }
  }
  return found.sort((a, b) => a.from - b.from);
}

export function coverSecrets(text: string): string {
  return secretsIn(text)
    .reverse()
    .reduce(
      (covered, { from, to }) =>
        covered.slice(0, from) + BAR + covered.slice(to),
      text
    );
}

/** What a field with covered passwords holds after somebody went on typing in
 *  it. `before`: the text behind the bars. A bar that lost a dot is gone. */
export function uncover(shown: string, before: string): string {
  const secrets = secretsIn(before).map(({ from, to }) =>
    before.slice(from, to)
  );
  if (!secrets.length) return shown;
  return shown.replace(/•+/g, bar => {
    const secret = secrets.shift();
    if (secret === undefined) return bar;
    return bar.length < BAR.length ? '' : secret + bar.slice(BAR.length);
  });
}

/** Puts it into a field, with the caret where it was. */
export function showIn(
  field: HTMLInputElement | HTMLTextAreaElement,
  text: string
): void {
  if (field.value === text) return;
  const behind = field.value.length - (field.selectionEnd ?? 0);
  field.value = text;
  const at = Math.max(0, text.length - behind);
  field.setSelectionRange(at, at);
}

/** One line of what may be several. */
export const inOneLine = (text: string): string =>
  text.replace(/\s*[\r\n]+\s*/g, ' ').trim();
