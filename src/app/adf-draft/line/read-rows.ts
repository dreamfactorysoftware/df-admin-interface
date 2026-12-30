/** What a sentence says about the rows of a table: "where region is 3". */

export interface Token {
  /** As it stands in the text. */
  text: string;
  /** Without the marks around it, in small letters. */
  word: string;
  /** A comma or a stop follows. */
  ends: boolean;
  quoted?: boolean;
}

export interface Condition {
  /** As it was typed; empty where no column was named. */
  column: string;
  operator: string;
  value: string;
}

export interface SaidRows {
  /** The words, for a person who has to say what they mean. */
  text: string;
  /** What was understood of it, and all of it unless `open`. */
  conditions: Condition[];
  /** A part was not understood. */
  open: boolean;
}

/** What the reader knows of the words around. */
export interface Around {
  /** A column with exactly this name. */
  isColumn(name: string): boolean;
  /** Somebody, a table or an API begins here. */
  isNamed(at: number): boolean;
  isVerb(word: string): boolean;
  /** Says nothing by itself. */
  isFiller(word: string): boolean;
  /** "max 60", "60 calls a minute", "60 per hour" */
  isLimit(at: number): boolean;
  /** "covered", "as stored": how a column arrives. */
  isLook(at: number): boolean;
  /** "own" is a word of a name here: "Own Brand Portal reads orders". */
  isOwnName(at: number): boolean;
  /** A table was named before, so that a condition can be about it. */
  hasTable: boolean;
}

/** A condition follows, whatever comes. */
const STRONG = /^(where|whose|having)$/;
/** One may follow. */
const WEAK = /^(only|just|with|for|if|when|while|in|of|from|by)$/;
const EXCEPT = /^(without|except|excluding|not)$/;
const BETWEEN_CUES =
  /^(the|its|their|a|an|all|rows?|records?|entries|those|these|ones?|with|where|whose|for|column|field)$/;
/** They stand for something else and are no name of a column. */
const PRONOUN =
  /^(it|its|he|she|they|them|this|that|these|those|there|we|you|i|who|which|what|a|an|the|and|or|but|to|not|is|are|be|only|just|with|without|where|whose|for|of|in|from|by)$/;
/** After it something else is said. */
const CUT =
  /^(and|or|but|&|where|whose|having|with|without|only|just|except|excluding|so|because|then|please|thanks|thank|if|when|while|for|to|as|on)$/;
/** They depend on who or when, which a value does not. */
const RELATIVE =
  /^(own|theirs?|his|hers?|mine|my|our|ours|your|yours|whoever|same|current|today|yesterday|tomorrow|now|last|this|next|that|these|those|recent)$/;
const NUMBER = /^-?\d+(\.\d+)?$/;
const DATE = /^\d{4}-\d\d(-\d\d)?([T ]?\d\d:\d\d(:\d\d)?)?$/i;
/** A point or a decimal point: "1.000" can be both. */
const THOUSANDS = /^-?[1-9]\d{0,2}(\.\d{3})+$/;
const VALUE = /^-?[\p{L}\p{N}][\p{L}\p{N}_.:@+/-]*$/u;

/** "region=3" is as good as "region = 3"; what stands in quotes is one word. */
export function tokensOf(line: string): Token[] {
  return (
    (
      line
        .replace(/(\d)\s*\/\s*(?=[a-z])/gi, '$1 /')
        // What stands behind "://" is one address, with signs of its own.
        .replace(
          /([a-z][\w+.-]*:\/\/\S*)|(<>|[<>!=]=|=>|=<|=|<|>)/gi,
          (_, address, sign) => address ?? ` ${sign} `
        )
        .match(
          /(?:"[^"]+"|“[^”]+”|(?<=^|[\s(])'[^']+'(?=$|[\s,;.:)]))[,;:.!?)\]]*|\S+/g
        ) ?? []
    ).map((text): Token => {
      const quoted = /^(?:"([^"]+)"|“([^”]+)”|'([^']+)')([,;:.!?)\]]*)$/.exec(
        text
      );
      if (quoted) {
        const said = quoted[1] ?? quoted[2] ?? quoted[3];
        return {
          text: said,
          word: said.toLowerCase(),
          ends: /[,;:.!?]/.test(quoted[4]),
          quoted: true,
        };
      }
      const bare = text.replace(/^["'“([]+|["'”)\],;:.!?]+$/g, '');
      return {
        text: bare || text,
        word: bare.replace(/['’]s$/, '').toLowerCase(),
        ends: /[,;:.!?]$/.test(text),
      };
    })
  );
}

const NEGATED: Record<string, string> = {
  '=': '!=',
  '!=': '=',
  '>': '<=',
  '<=': '>',
  '<': '>=',
  '>=': '<',
  in: 'not in',
  'not in': 'in',
  'is null': 'is not null',
  'is not null': 'is null',
};
const SIGNS: Record<string, string> = {
  '=': '=',
  '==': '=',
  '!=': '!=',
  '<>': '!=',
  '>': '>',
  '>=': '>=',
  '=>': '>=',
  '<': '<',
  '<=': '<=',
  '=<': '<=',
};
/** Longer ones first. */
const COMPARE: ReadonlyArray<[words: RegExp, size: number, operator: string]> =
  [
    [/^(greater|more|larger|bigger|higher|later) than or equal to$/, 5, '>='],
    [/^(less|smaller|lower|fewer|earlier) than or equal to$/, 5, '<='],
    [/^no (less|fewer|earlier) than$/, 3, '>='],
    [/^no (more|later|higher) than$/, 3, '<='],
    [/^(greater|more|larger|bigger|higher|later) than$/, 2, '>'],
    [/^(less|smaller|lower|fewer|earlier) than$/, 2, '<'],
    [/^at least$/, 2, '>='],
    [/^(at most|up to)$/, 2, '<='],
    [/^equal to$/, 2, '='],
    [/^(starts?|starting|begins?|beginning) with$/, 2, 'starts with'],
    [/^(ends?|ending) with$/, 2, 'ends with'],
    [/^(one|any) of$/, 2, 'in'],
    [/^(over|above|after)$/, 1, '>'],
    [/^(under|below|before)$/, 1, '<'],
    [/^since$/, 1, '>='],
    [/^(until|till)$/, 1, '<='],
    [/^(equals?|exactly)$/, 1, '='],
    [/^(contains?|containing)$/, 1, 'contains'],
    [/^between$/, 1, 'between'],
    [/^in$/, 1, 'in'],
    [/^(null|empty|blank|missing)$/, 1, 'is null'],
  ];

interface Operator {
  size: number;
  /** Null: there is no such comparison here. */
  operator: string | null;
  /** Made of a sign: nothing but a comparison looks like this. */
  sign: boolean;
}

function operatorAt(tokens: Token[], at: number): Operator | null {
  const word = (n: number) =>
    tokens[n]?.quoted ? '' : (tokens[n]?.word ?? '');
  const raw = tokens[at]?.quoted ? '' : (tokens[at]?.text ?? '');
  if (SIGNS[raw]) return { size: 1, operator: SIGNS[raw], sign: true };
  let n = at;
  let not = false;
  if (/^(must|should|has|have)$/.test(word(n)) && word(n + 1) === 'be') n += 2;
  else if (/^(is|are|was|were)$/.test(word(n))) n++;
  else if (/^(isn['’]t|isnt|aren['’]t|arent)$/.test(word(n))) {
    n++;
    not = true;
  } else if (/^(does|do)$/.test(word(n)) && word(n + 1) === 'not') n++;
  if (word(n) === 'not') {
    n++;
    not = true;
  }
  const found = COMPARE.find(([words, size]) =>
    words.test(
      Array.from({ length: size }, (_, i) => word(n + i))
        .join(' ')
        .replace(/^contain$/, 'contains')
    )
  );
  if (found) {
    const operator = not ? (NEGATED[found[2]] ?? null) : found[2];
    return { size: n + found[1] - at, operator, sign: false };
  }
  return n > at
    ? { size: n - at, operator: not ? '!=' : '=', sign: false }
    : null;
}

interface Read {
  /** The first word that is no part of it. */
  end: number;
  conditions: Condition[];
  open: boolean;
}

/** Reads the conditions that begin at a word; null: none do. */
export function rowsAt(
  tokens: Token[],
  at: number,
  around: Around
): { size: number; rows: SaidRows } | null {
  const word = (n: number) =>
    tokens[n]?.quoted ? '' : (tokens[n]?.word ?? '');
  let first = at;
  let strong = false;
  let cued = false;
  let except = false;
  for (;;) {
    const here = word(first);
    if (tokens[first]?.ends) break;
    if (STRONG.test(here)) strong = true;
    else if (EXCEPT.test(here)) except = true;
    else if (!(cued && BETWEEN_CUES.test(here)) && !WEAK.test(here)) break;
    // "in" and "of" say little: they need a column that is known.
    cued ||= strong || except || /^(only|just|with|if|when|while)$/.test(here);
    first++;
  }
  // Theirs are other rows for everybody who calls.
  const own = word(first) === 'own' && !around.isOwnName(first);
  if (!own && ((!cued && !around.hasTable) || around.isLimit(first))) {
    return null;
  }

  /** Something else begins here. */
  const isOther = (n: number): boolean =>
    n >= tokens.length ||
    CUT.test(word(n)) ||
    /^https?:/i.test(tokens[n].text) ||
    around.isLimit(n) ||
    around.isNamed(n) ||
    leadsToVerb(n);
  /** Up to three words of a name, then a verb. */
  function leadsToVerb(n: number): boolean {
    for (let i = n; i < Math.min(n + 4, tokens.length); i++) {
      if (around.isVerb(word(i))) return true;
      if (tokens[i].ends || CUT.test(word(i))) return false;
    }
    return false;
  }
  /** To the end of what cannot be read. */
  const over = (from: number): number => {
    let n = from;
    while (n < tokens.length && !(n > from && tokens[n - 1].ends)) {
      if (n > from && isOther(n)) break;
      n++;
    }
    return n;
  };

  const valueAt = (
    n: number
  ): { end: number; value: string; open: boolean } => {
    const start = /^(the|a|an)$/.test(word(n)) && !tokens[n].ends ? n + 1 : n;
    const token = tokens[start];
    if (!token || around.isLimit(start)) {
      return { end: start, value: '', open: true };
    }
    if (token.quoted) {
      return { end: start + 1, value: asValue(token.text), open: false };
    }
    if (CUT.test(token.word) || RELATIVE.test(token.word)) {
      return { end: over(start), value: '', open: true };
    }
    const plain = NUMBER.test(token.text) || DATE.test(token.text);
    let end = start + 1;
    let open = !VALUE.test(token.text) || THOUSANDS.test(token.text);
    // "New York", but not the name of whoever comes next.
    while (!tokens[end - 1].ends && !isOther(end)) {
      if (!/^(rows?|records?|entries)$/.test(word(end))) open ||= plain;
      open ||= !VALUE.test(tokens[end].text) || around.isFiller(word(end));
      end++;
    }
    // Which of the words before the verb are still the value is a guess.
    if (
      !plain &&
      !tokens[end - 1].ends &&
      leadsToVerb(end) &&
      !CUT.test(word(end)) &&
      !around.isNamed(end) &&
      !around.isVerb(word(end)) &&
      !around.isVerb(word(end + 1))
    ) {
      open = true;
    }
    return {
      end,
      value: asValue(
        tokens
          .slice(start, end)
          .map(({ text }) => text)
          .join(' ')
      ),
      open,
    };
  };

  /** Column, comparison and value. `sure`: they are looked for here; `firm`:
   *  behind a "where", nothing else can stand here. */
  const conditionAt = (n: number, sure: boolean, firm = false): Read | null => {
    if (around.isLimit(n)) return null;
    let size = 0;
    for (let words = 3; words > 0 && !size; words--) {
      const part = tokens.slice(n, n + words);
      if (part.length < words || part.slice(0, -1).some(({ ends }) => ends)) {
        continue;
      }
      if (around.isColumn(part.map(one => one.word).join(' '))) size = words;
    }
    const known = size > 0;
    if (!size) size = 1;
    const name = tokens[n];
    if (!name || tokens[n + size - 1].ends) return null;
    const operator = operatorAt(tokens, n + size);
    if (!known) {
      if (name.quoted ? !operator : PRONOUN.test(name.word)) return null;
      const named = around.isNamed(n) || around.isVerb(name.word);
      if (named && !operator?.sign && !firm) return null;
      if (!operator && !firm) return null;
      if (!operator?.sign && !sure && around.isFiller(name.word)) return null;
      if (!operator && !NUMBER.test(tokens[n + size]?.text ?? '')) return null;
    }
    const column =
      // Behind "where" it is a column, also with the name of a table.
      !known && around.isNamed(n) && !(firm && operator)
        ? ''
        : tokens
            .slice(n, n + size)
            .map(({ text }) => text)
            .join(' ');
    if (!operator) {
      // "status open": beside a column that is known.
      const next = n + size;
      // "Except vip ones": what makes a row one of them is not said.
      if (sure && /^ones?$/.test(word(next))) {
        return { end: next + 1, conditions: [], open: true };
      }
      if (
        next >= tokens.length ||
        around.isLook(next) ||
        CUT.test(word(next)) ||
        around.isVerb(word(next)) ||
        around.isColumn(word(next)) ||
        (around.isFiller(word(next)) && !tokens[next].quoted) ||
        (!sure && !NUMBER.test(tokens[next].text))
      ) {
        return null;
      }
      const { end, value, open } = valueAt(next);
      return value
        ? { end, conditions: [{ column, operator: '=', value }], open }
        : null;
    }
    const from = n + size + operator.size;
    const bareIn = operator.size === 1 && operator.operator === 'in';
    // "Id and status in orders": where the columns are.
    if (bareIn && (from >= tokens.length || isOther(from))) return null;
    if (
      operator.operator === 'is null' ||
      operator.operator === 'is not null'
    ) {
      return {
        end: from,
        conditions: [{ column, operator: operator.operator, value: '' }],
        open: !column,
      };
    }
    if (around.isLook(from) && !operator.sign) return null;
    if (operator.operator === 'between') {
      const low = valueAt(from);
      const high = word(low.end) === 'and' ? valueAt(low.end + 1) : null;
      return {
        end: high?.end ?? low.end,
        conditions: [
          { column, operator: '>=', value: low.value },
          { column, operator: '<=', value: high?.value ?? '' },
        ],
        open: low.open || !high || high.open,
      };
    }
    const said = valuesAt(from, column, operator.operator);
    return { ...said, open: said.open || !column };
  };

  /** One value, or several: "3 or 4", "in 3, 4 and 5". */
  const valuesAt = (
    from: number,
    column: string,
    operator: string | null
  ): Read => {
    let { end, value, open } = valueAt(from);
    const values = [value];
    const more = /^(more|higher|above|later|greater|over)$/;
    const less = /^(less|lower|fewer|below|earlier|under)$/;
    let said = operator;
    if (word(end) === 'or' && operator === '=') {
      const next = word(end + 1);
      if (more.test(next) || less.test(next)) {
        return {
          end: end + 2,
          conditions: [
            { column, operator: more.test(next) ? '>=' : '<=', value },
          ],
          open,
        };
      }
    }
    const list = operator === 'in' || operator === 'not in';
    const joins = (n: number) =>
      word(n) === 'or' ||
      (list && (word(n) === 'and' || (n === end && tokens[n - 1]?.ends)));
    while (end < tokens.length && !open && joins(end)) {
      const next = /^(or|and)$/.test(word(end)) ? end + 1 : end;
      if (conditionAt(next, true) || (list && isOther(next))) {
        // Either this or something else is no condition of a role here.
        open ||= word(end) === 'or';
        if (open) end = over(next);
        break;
      }
      const one = valueAt(next);
      if (!one.value) {
        open = true;
        end = Math.max(one.end, next);
        break;
      }
      values.push(one.value);
      ({ end } = one);
      open ||= one.open;
    }
    if (list && values.length === 1) {
      // "Is in 3" is "is 3"; "is in progress" can be both.
      open ||= !NUMBER.test(value);
      said = operator === 'in' ? '=' : '!=';
      if (open) value = '';
    }
    if (values.length > 1 && said === '=') said = 'in';
    if (values.length > 1 && said === '!=') said = 'not in';
    const several = said === 'in' || said === 'not in';
    if (values.length > 1 && !several) open = true;
    return {
      end,
      conditions: [
        {
          column,
          operator: said ?? '=',
          value: !said ? '' : several ? `(${values.join(', ')})` : value,
        },
      ],
      open: open || said === null,
    };
  };

  const text = (from: number, to: number): string =>
    tokens
      .slice(from, to)
      .map(one => one.text)
      .join(' ');
  const answer = (end: number, rows: Omit<SaidRows, 'text'>) => ({
    size: end - at,
    // "Except region 3" must not read like "region 3".
    rows: { text: (!except && text(first, end)) || text(at, end), ...rows },
  });

  const read = own ? null : conditionAt(first, cued, strong);
  if (!read) {
    if (!strong && !own) return null;
    const end = Math.max(over(first), at + 1);
    return answer(end, { conditions: [], open: true });
  }
  let { end, open } = read;
  const conditions = [...read.conditions];
  let several = conditions.length > 1;
  for (;;) {
    if (end >= tokens.length) break;
    const ended = tokens[end - 1].ends;
    let next = end;
    while (/^(and|&|where|whose|with|only|the|its)$/.test(word(next))) next++;
    if (next === end && !ended) break;
    const added = /^(and|&)$/.test(word(end));
    const more = conditionAt(next, next > end, STRONG.test(word(next - 1)));
    if (more) {
      conditions.push(...more.conditions);
      ({ end } = more);
      open ||= more.open;
      several = true;
      continue;
    }
    // "region is 3 and open": the second one was about the rows too.
    if (
      added &&
      next < tokens.length &&
      !isOther(next) &&
      // "And nothing else" ends the sentence.
      !/^nothing (else|more)$/.test(`${word(next)} ${word(next + 1)}`) &&
      !around.isFiller(word(next)) &&
      !around.isColumn(word(next)) &&
      !around.isLook(next)
    ) {
      end = over(next);
      open = true;
    }
    break;
  }
  if (except) {
    // "Without region 3 and status open" can be meant in two ways.
    if (several) open = true;
    for (const one of conditions) {
      const other = NEGATED[one.operator];
      if (other) one.operator = other;
      else open = true;
    }
  }
  return answer(end, { conditions, open });
}

/** With words in it that a condition is made of, a value stands in quotes. */
const asValue = (text: string): string =>
  /\b(and|or|nor|xor|between)\b|[()&|=<>]/i.test(text) && !text.includes("'")
    ? `'${text}'`
    : text;
