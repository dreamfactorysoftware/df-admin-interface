import {
  MetricAggregate,
  NoteTarget,
  SEMANTIC_KINDS,
  SemanticEntry,
  SemanticParam,
  SemanticRunTarget,
  Translate,
  glossaryTarget,
} from './semantic-catalog';

/**
 * What one row of the catalog shows. Built once per entry object: the rows
 * compare inputs by identity, and a new `run` target would reset a result
 * that is on screen.
 */
export interface SemanticEntryView {
  entry: SemanticEntry;
  id: number;
  /** A query is recognised by its question, everything else by its name. */
  title: string;
  /** The meaning, the calculation, the note, or a query's name. */
  says: string;
  /** The real table, column or filter; for a query its sort and limit too. */
  code: string;
  /** What agents read next to it; empty when it only repeats the row. */
  description: string;
  /** A note that warns. */
  warning: boolean;
  aiDraft: boolean;
  /** null = nothing to run: a note, a term that is only words, or broken. */
  run: SemanticRunTarget | null;
  params: SemanticParam[];
  unit: string;
  /** Lower-case text the search looks through. */
  haystack: string;
}

/**
 * What the server writes into a draft's description about where it came from.
 * The icon (AI) and the column under it (comments) already say so.
 */
const ORIGIN =
  /\s*\(AI draft, confidence [0-9.]+\)\s*$|^Seeded from the (label|description|database comment) (of|on) .*\.$/;

const NO_PARAMS: SemanticParam[] = [];

function calculation(d: any, t: Translate): string {
  const parts = ((d.aggregates ?? []) as MetricAggregate[]).map(a =>
    a.field === '*'
      ? t('page.calc.rows')
      : t(`page.calc.${a.function}`, { field: a.field })
  );
  const by = d.group_by?.length
    ? t('summary.by', { fields: d.group_by.join(', ') })
    : '';
  return parts.join(', ') + by;
}

/** " sorted by principal descending, 5 rows at most", or what is set of it. */
function sortAndLimit(d: any, t: Translate): string {
  const order = String(d.order ?? '')
    .split(',')
    .map(part =>
      part
        .trim()
        .replace(/\s+asc$/i, '')
        .replace(/\s+desc$/i, ` ${t('page.descending')}`)
    )
    .filter(part => part);
  const limit = Number(d.limit ?? 0);
  return (
    (order.length ? t('page.sorted', { fields: order.join(', ') }) : '') +
    (limit ? t(limit === 1 ? 'page.oneRow' : 'page.rows', { limit }) : '')
  );
}

/** Text without what a reader would not notice: case, spaces, a full stop. */
function plain(text: string): string {
  return text.trim().replace(/\s+/g, ' ').replace(/\.$/, '').toLowerCase();
}

function noteTargets(d: any): string {
  return ((d.applies_to ?? []) as NoteTarget[])
    .map(n => (n.field ? `${n.table}.${n.field}` : n.table))
    .join(', ');
}

/**
 * The editor names a note after its first sentence, or after how a long one
 * starts. Such a row reads on from its title instead of saying it twice.
 */
function noteTexts(name: string, text: string): [title: string, says: string] {
  const rest = text.startsWith(name) ? text.slice(name.length) : null;
  if (rest === null) return [name, text];
  if (/^\.?$/.test(rest)) return [name, ''];
  if (/^\. /.test(rest)) return [name, rest.slice(2)];
  if (/[.!?]$/.test(name) && rest[0] === ' ') return [name, rest.slice(1)];
  // Shorter than where the editor cuts: somebody chose this name.
  const cut = name.length > 30 && /^[ ,;:]/.test(rest);
  return cut ? [`${name}…`, `…${rest.trim()}`] : [name, text];
}

export function entryView(
  entry: SemanticEntry,
  t: Translate
): SemanticEntryView {
  const d = entry.definition ?? {};
  let title = entry.name;
  let says = '';
  let code = '';
  let runs = false;
  switch (entry.kind) {
    case 'term':
      says = d.meaning ?? '';
      code = glossaryTarget({ maps_to: d.maps_to ?? {} }, t);
      runs =
        !!d.maps_to?.table &&
        (d.maps_to.value !== undefined || !!d.maps_to.filter);
      break;
    case 'note':
      [title, says] = noteTexts(
        entry.name,
        (d.text ?? '').trim().replace(/\s+/g, ' ')
      );
      code = noteTargets(d);
      break;
    case 'metric':
      says = calculation(d, t);
      code = glossaryTarget({ table: d.table, filter: d.filter }, t);
      runs = true;
      break;
    case 'query':
      title = d.question || entry.name;
      says = title === entry.name ? '' : entry.name;
      code =
        glossaryTarget({ table: d.table, filter: d.filter }, t) +
        sortAndLimit(d, t);
      runs = true;
      break;
  }
  const description = (entry.description ?? '').replace(ORIGIN, '');
  const shown = [title, says, d.text ?? ''].map(plain);
  return {
    entry,
    id: entry.id,
    title,
    says,
    code,
    description: shown.includes(plain(description)) ? '' : description,
    warning: entry.kind === 'note' && d.severity !== 'info',
    aiDraft: entry.status === 'draft' && entry.source === 'drafted',
    run: runs && entry.status !== 'stale' ? { id: entry.id } : null,
    params: d.params ?? NO_PARAMS,
    unit: d.unit ?? '',
    haystack: [
      title,
      says,
      code,
      description,
      d.text ?? '',
      ...(d.synonyms ?? []),
    ]
      .join('\n')
      .toLowerCase(),
  };
}

const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

/** Metrics, queries, notes, terms; by title within each. */
export function compareViews(
  a: SemanticEntryView,
  b: SemanticEntryView
): number {
  return (
    SEMANTIC_KINDS.indexOf(a.entry.kind) -
      SEMANTIC_KINDS.indexOf(b.entry.kind) || collator.compare(a.title, b.title)
  );
}
