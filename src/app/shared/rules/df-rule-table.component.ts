import { NgClass, NgFor, NgIf, NgTemplateOutlet } from '@angular/common';
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  HostBinding,
  Input,
  NgZone,
  OnDestroy,
  Output,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import type { Door } from '../shell/doors';
import type { Cell } from './df-cell-open.component';
import { DfMarkComponent } from './df-mark.component';
import { DfSentenceComponent } from './df-sentence.component';
import type { RuleBook } from './rule-book';
import { madeOf } from './rule-calls';
import { Group, OTHERS, RuleColumn, columnsOf, isIn } from './rule-groups';
import {
  Layout,
  RuleRow,
  layoutOf,
  reachingOf,
  rowsOf,
  ruleOf,
  sameWritesOf,
  runsOf,
  writesOf,
} from './rule-rows';
import { aboutOf, namesOf, ruleText } from './rule-text';
import { ALL_ROWS, windowOf } from './rule-window';
import type { Api, Rule, Verb } from './rules.types';
import { runsText } from './runs';
import { Say, sayOf } from './say';
import { adminsText } from './admins';
import {
  Mark,
  Tone,
  coveredColumns,
  kindsInShort,
  limitsOf,
  markBeside,
  markOf,
  rateText,
  sentenceOf,
  timeText,
} from './sentence';

/** What a page knows of an API and the sheet does not: whether it answers, who
 *  was asked. */
export interface ApiNote {
  mark?: Mark;
  /** Beside its name in the first column of callers. */
  left?: string;
  right?: string;
  wrong?: boolean;
  /** Beside its number of tables where APIs are folded: "since 02:10". */
  short?: string;
  /** At the end of its line: the way to its page. */
  door?: Door & { text: string };
}

/** A caller as it will be: a column more, on white paper with a dashed edge. */
export interface DraftColumn {
  book: RuleBook;
  who: string;
  name: string;
  /** Others the same draft is about. */
  more?: number;
  /** Where somebody goes on with it. */
  door?: Door;
}

interface Head {
  id: string;
  title: string;
  /** The title without its verb. */
  names: string;
  subs: string[];
  /** Of a draft: where somebody goes on with it. */
  door?: Door | null;
  column: RuleColumn;
  draft: boolean;
  /** Can be put in front, where groups come and go by their size. */
  pins: boolean;
  /** It writes the same to every table: said once, in the last line. */
  writesAlike: boolean;
  /** Opens in place. */
  opens: boolean;
  open: boolean;
  foot: string;
}

interface CellView {
  /** Large word; empty where nothing is allowed. */
  word: string;
  /** What one should know about it; `soft`: what is covered anyway. */
  small: string;
  soft: string;
  mark: Mark | null;
  quiet: boolean;
  label: string;
  who: string;
}

interface RowView {
  row: RuleRow;
  index: number;
  head: string;
  count: string;
  cells: CellView[];
  /** Instead of cells. */
  left: string;
  right: string;
  mark: Mark | null;
  wrong: boolean;
  text: string;
  /** Whose cell a press on the text opens; empty: it is no button. */
  who: string;
  door: ApiNote['door'] | null;
}

const NAME_WIDTH = { lines: 248, counts: 228 };
const COLUMN_WIDTH = { lines: 200, counts: 116 };
/** Of "Without a key", and from where on there is room for it. */
const KEYLESS_WIDTH = 128;
const KEYLESS_FROM = 1080;
/** Until the first one is measured. */
const ROW_HEIGHT = 32;
/** About as wide is a letter: in a word of the table, and beside it. */
const LETTER = { word: 9.4, small: 7 };
/** Space beside a word, and what a mark takes. */
const GAP = { cell: 28, mark: 22 };
/** Names of a group that is open in place. */
const NAMED = 12;
/** Up to so many callers stand by their own names. */
const FEW_NAMES = 3;
const NOTHING_BESIDE = { small: '', soft: '' };
/** So many columns that differ say nothing beside each other. */
const TOO_MANY = 40;
const WRITES: readonly Verb[] = ['create', 'change', 'delete'];
const EMPTY = {
  count: '',
  cells: [] as CellView[],
  left: '',
  right: '',
  mark: null,
  wrong: false,
  text: '',
  who: '',
  door: null,
};

/** Widths for these needs. What is over goes to all of them alike. */
export function shared(needs: number[], free: number): number[] {
  const all = needs.reduce((sum, n) => sum + n, 0);
  if (all <= free) return needs.map(n => Math.floor((n * free) / all));
  // The modest ones first; each leaves more to the rest.
  const widths = [...needs];
  let [left, count] = [free, needs.length];
  for (const at of needs.map((_, i) => i).sort((a, b) => needs[a] - needs[b])) {
    widths[at] = Math.floor(Math.min(needs[at], left / count));
    left -= widths[at];
    count--;
  }
  return widths;
}

/**
 * Who gets what: data down, callers across, and each column a sentence written
 * downwards. It draws a `RuleBook` and asks for nothing: what has to be read it
 * says with `unfold`, what somebody wants to see with `opened`.
 *
 *   <df-rule-table [book]="rules.book()!" (unfold)="rules.readTables($event)"
 *     (opened)="cell = $event"></df-rule-table>
 */
@Component({
  selector: 'df-rule-table',
  standalone: true,
  imports: [
    DfMarkComponent,
    DfSentenceComponent,
    NgClass,
    NgFor,
    NgIf,
    NgTemplateOutlet,
    RouterLink,
    TranslocoPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './df-rule-table.component.html',
  styleUrls: ['./df-rule-table.component.scss'],
})
export class DfRuleTableComponent implements AfterViewInit, OnDestroy {
  private host: HTMLElement = inject(ElementRef).nativeElement;
  private zone = inject(NgZone);
  private transloco = inject(TranslocoService);

  private in = {
    book: signal<RuleBook | null>(null),
    pinned: signal<readonly string[]>([]),
    found: signal<{ api: string; table: string } | null>(null),
    only: signal<'personal' | 'broken' | null>(null),
    apis: signal<((api: Api) => boolean) | null>(null),
    tables: signal<((api: Api, table: string) => boolean) | null>(null),
    callers: signal<readonly string[] | null>(null),
    at: signal<Cell | null>(null),
    draft: signal<DraftColumn | null>(null),
    notes: signal<ReadonlyMap<string, ApiNote>>(new Map()),
    layout: signal<Layout | null>(null),
  };

  @Input({ required: true }) set book(book: RuleBook) {
    this.in.book.set(book);
  }
  /** Ids of callers or groups, in front. */
  @Input() set pinned(ids: readonly string[]) {
    this.in.pinned.set(ids);
  }
  /** A table somebody asked for: large, with everybody who gets it. */
  @Input() set found(found: { api: string; table: string } | null) {
    this.in.found.set(found);
  }
  @Input() set only(only: 'personal' | 'broken' | null) {
    this.in.only.set(only);
  }
  /** Only these; null: all. */
  @Input() set apis(apis: ((api: Api) => boolean) | null) {
    this.in.apis.set(apis);
  }
  @Input() set tables(tables: ((api: Api, table: string) => boolean) | null) {
    this.in.tables.set(tables);
  }
  @Input() set callers(ids: readonly string[] | null) {
    this.in.callers.set(ids);
  }
  /** The cell that stands open above. */
  @Input() set at(cell: Cell | null) {
    this.in.at.set(cell);
  }
  @Input() set draft(draft: DraftColumn | null) {
    this.in.draft.set(draft);
  }
  /** By the name of the API. */
  @Input() set notes(notes: ReadonlyMap<string, ApiNote>) {
    this.in.notes.set(notes);
  }
  /** Chosen by size unless said. */
  @Input() set layout(layout: Layout | null) {
    this.in.layout.set(layout);
  }

  /** A cell was pressed. */
  @Output() opened = new EventEmitter<Cell>();
  /** Its tables are needed; `again`: the last read failed. */
  @Output() unfold = new EventEmitter<Api>();
  @Output() pin = new EventEmitter<{ id: string; on: boolean }>();

  private turned = signal<ReadonlySet<number>>(new Set());
  private openedColumns = signal<readonly string[]>([]);
  private width = signal(1344);
  private first = signal(0);
  private view = signal({ top: 0, height: 900 });
  private rowHeight = signal(ROW_HEIGHT);
  private say = computed<Say>(() => sayOf(this.transloco));

  readonly narrow = computed(() => this.width() < 868);
  @HostBinding('class.narrow') get isNarrow() {
    return this.narrow();
  }
  readonly phone = computed(() => this.width() < 568);
  readonly how = computed<Layout>(() => {
    const [book, said] = [this.in.book(), this.in.layout()];
    return said ?? (book ? layoutOf(book) : 'lines');
  });

  private groups = computed(() => {
    const [book, wanted] = [this.in.book(), this.in.callers()];
    if (!book) return [];
    return wanted
      ? book.groups.filter(group => wanted.some(id => isIn(group, id)))
      : book.groups;
  });

  /** Only some APIs are shown: who gets something from them stands in front. */
  private about = computed(() => {
    const [book, shown] = [this.in.book(), this.in.apis()];
    if (!book || !shown) return null;
    const apis = book.apis.filter(shown);
    const reached = new Set(
      this.groups().filter(({ seats }) =>
        seats.some(({ who }) =>
          apis.some(api => book.rule(who, api)?.verbs.length)
        )
      )
    );
    return (group: Group) => reached.has(group);
  });

  /** Every column there could be, for the choice on a small screen. */
  readonly all = computed(() =>
    columnsOf(this.groups(), {
      pinned: this.in.pinned(),
      opened: this.narrow() ? [OTHERS] : this.openedColumns(),
      about: this.about(),
    })
  );
  readonly chosen = computed(() =>
    Math.max(0, Math.min(this.first(), this.all().length - 1))
  );

  private columns = computed<RuleColumn[]>(() => {
    if (this.narrow()) {
      const from = this.chosen();
      return this.all().slice(from, from + (this.phone() ? 1 : 2));
    }
    const how = this.how();
    const free =
      this.width() -
      NAME_WIDTH[how] -
      (this.keylessAt() === 'column' ? KEYLESS_WIDTH : 0);
    const room =
      Math.floor(free / COLUMN_WIDTH[how]) - (this.in.draft() ? 2 : 0);
    return columnsOf(this.groups(), {
      pinned: this.in.pinned(),
      opened: this.openedColumns(),
      room: Math.max(1, room),
      about: this.about(),
    });
  });

  /** Where it says what a call without a key gets: in a column of its own, in
   *  the last line, or below on a phone. */
  readonly keylessAt = computed<'column' | 'foot' | 'below'>(() => {
    if (this.phone()) return 'below';
    return this.how() === 'lines' &&
      !this.in.draft() &&
      this.groups().length > 0 &&
      this.width() >= KEYLESS_FROM
      ? 'column'
      : 'foot';
  });
  /** Columns beside the names; without a caller one says so. */
  readonly span = computed(() =>
    Math.max(1, this.heads().length + +(this.keylessAt() === 'column'))
  );
  /** Why there is no row at all. */
  readonly none = computed(() => {
    const book = this.in.book();
    if (book?.apis.length) return 'rules.table.nothingFound';
    return book?.facts.sheet.hidden.apis
      ? 'rules.table.noneYours'
      : 'rules.table.noData';
  });

  readonly heads = computed<Head[]>(() => {
    const book = this.in.book();
    if (!book) return [];
    const draft = this.in.draft();
    const heads = this.columns().map(column => this.head(book, column));
    const group = draft?.book.group(draft.who);
    if (draft && group) {
      const column: RuleColumn = {
        id: `draft ${draft.who}`,
        kind: 'group',
        groups: [group],
        pinned: false,
        opened: false,
      };
      heads.push({
        ...this.head(draft.book, column),
        title: this.say().text(
          'rules.table.reads',
          { who: draft.name },
          group.callers.length || 1
        ),
        subs: [
          this.say().text('rules.table.draft'),
          ...(draft.more
            ? [
                this.say().text(
                  'rules.table.draftMore',
                  { n: draft.more },
                  draft.more
                ),
              ]
            : []),
        ],
        door: draft.door ?? null,
        draft: true,
        pins: false,
        opens: false,
      });
    }
    return heads;
  });

  readonly rows = computed<RuleRow[]>(() => {
    const book = this.in.draft()?.book ?? this.in.book();
    return book
      ? rowsOf(book, {
          layout: this.how(),
          turned: this.turned(),
          found: this.in.found(),
          only: this.in.only(),
          tables: this.in.tables(),
          apis: this.in.apis(),
        })
      : [];
  });

  readonly part = computed(() => {
    const { top, height } = this.view();
    return windowOf(this.rows().length, this.rowHeight(), top, height);
  });
  /** The place of the one Tab stop: row and column of the grid. */
  private stop = signal({ row: '', col: 0 });
  /** The same as a place in the rows; the first one until somebody was there. */
  private stopAt = computed(() => {
    const { row, col } = this.stop();
    const index = this.rows().findIndex(({ id }) => id === row);
    return index < 0 ? { index: 0, col: 0 } : { index, col };
  });
  /** The column somebody stands in; 0 until then. */
  readonly stopColumn = computed(() => this.stop().col);
  /** The row in focus is drawn beside the part in sight and takes its place. */
  readonly before = computed(() => {
    const { from } = this.part();
    return (from - +(this.stopAt().index < from)) * this.rowHeight();
  });
  readonly after = computed(() => {
    const [{ to }, count] = [this.part(), this.rows().length];
    const { index } = this.stopAt();
    return (count - to - +(index >= to && index < count)) * this.rowHeight();
  });

  readonly shown = computed<RowView[]>(() => {
    const [book, { from, to }] = [this.in.book(), this.part()];
    if (!book) return [];
    const rows = this.rows();
    const views = rows
      .slice(from, to)
      .map((row, i) => this.rowView(book, row, from + i));
    // Focus stays where it is, however far one scrolls.
    const kept = this.stopAt().index;
    if (kept < from) {
      views.unshift(this.rowView(book, rows[kept], kept));
    } else if (kept >= to && kept < rows.length) {
      views.push(this.rowView(book, rows[kept], kept));
    }
    return views;
  });

  /** Everybody gets the room the own words need. Where that is too much, those
   *  who need most share what is left. */
  readonly widths = computed<Array<string | null>>(() => {
    const heads = this.heads();
    if (this.how() !== 'lines' || this.narrow() || heads.length < 2) {
      return heads.map(() => null);
    }
    const views = this.shown();
    const needs = heads.map((head, c) =>
      Math.max(
        head.title.length * LETTER.word + GAP.cell,
        ...views.map(({ cells }) => {
          const cell = cells[c];
          if (!cell) return 0;
          const beside = cell.small.length + cell.soft.length;
          const said = cell.mark
            ? GAP.mark + (cell.quiet ? 0 : cell.mark.word.length * LETTER.small)
            : 0;
          return (
            cell.word.length * LETTER.word +
            beside * LETTER.small +
            said +
            GAP.cell
          );
        })
      )
    );
    const free =
      this.width() -
      NAME_WIDTH.lines -
      (this.keylessAt() === 'column' ? KEYLESS_WIDTH : 0);
    return shared(needs, free).map(n => `${n}px`);
  });

  /** The same as sentences, for one caller at a time. */
  readonly sentences = computed(() => {
    const [book, column] = [this.in.book(), this.columns()[0]];
    if (!book || !column || !this.phone()) return [];
    const say = this.say();
    const group = column.groups[0];
    return this.rows().flatMap(row => {
      if (row.kind !== 'api') return [];
      const rule = ruleOf(book, group, row.api);
      const note = this.in.notes().get(row.api.name);
      if (!rule.verbs.length && !rule.span?.other && !note?.wrong) return [];
      const many = group.callers.length || 1;
      const whole = row.api.kind === 'whole';
      // Its name stands right above.
      const words =
        whole && rule.verbs.length
          ? say('rules.table.callsIt', {}, many)
          : sentenceOf(
              { ...rule, limit: null },
              { ...aboutOf(book, rule, row.api), many },
              say
            );
      return {
        api: row.api,
        note,
        words,
        /** Its tables unfold here; null: they stand there, or it has none. */
        open: this.how() === 'counts' && !whole ? row.open : null,
        mark: markBeside(rule, say),
        who: group.id,
        tables: this.rows().flatMap(one => {
          if (one.kind !== 'table' || one.api !== row.api) return [];
          const own = ruleOf(book, group, one.api, one.table);
          if (!own.verbs.length) return [];
          const beside = markBeside(own, say);
          return {
            name: one.table,
            ...this.beside(
              book,
              own,
              one.api,
              this.heads()[0]?.writesAlike ?? false,
              beside
            ),
            mark: beside,
          };
        }),
      };
    });
  });

  readonly data = computed(() => {
    const book = this.in.book();
    return book ? adminsText(book, this.say()) : '';
  });

  /** Marks that stand without their word, each with it once. Green has a line
   *  of its own. */
  readonly marks = computed<Mark[]>(() => {
    const found = new Map<string, Mark>();
    const add = (mark: Mark | null | undefined) => {
      if (!mark || mark.tone === 'on') return;
      const word = mark.short ?? mark.word;
      found.set(word, { ...mark, word });
    };
    if (this.phone()) return [];
    for (const { cells, mark, left } of this.shown()) {
      if (!left) add(mark);
      for (const cell of cells) if (cell.word && cell.quiet) add(cell.mark);
    }
    return [...found.values()];
  });

  /** The last line: what the green marks mean, and what is not shown. */
  readonly legend = computed(() => {
    const book = this.in.book();
    if (!book) return null;
    const say = this.say();
    const { tries, sheet, values } = book.facts;
    const { apis, roles, callers } = sheet.hidden;
    const limited = apis + roles + callers > 0;
    return {
      tried: tries
        ? say.text('rules.table.legend', { at: timeText(tries.at) })
        : '',
      rest: [
        ...(tries ? [] : [say.text('rules.table.worked')]),
        ...(limited ? [say.text('rules.table.hiddenRest')] : []),
        ...(limited && !values ? [say.text('rules.table.hiddenValues')] : []),
      ].join(' '),
    };
  });

  /** So many that differ: one has to say whom one means. */
  readonly tooMany = computed(() => {
    const n = this.groups().length;
    return !this.in.callers() && n > TOO_MANY
      ? this.say().text('rules.table.first', {
          n: this.groups().reduce((sum, g) => sum + g.callers.length, 0),
        })
      : '';
  });

  readonly keyless = computed(() => {
    const book = this.in.book();
    if (!book) return null;
    // One of them that lets somebody in is what one has to know.
    const proofs = book.apis.flatMap(api => book.withoutKey(api) ?? []);
    const open = proofs.some(({ result }) => result === 'not-refused');
    const say = this.say();
    const mark: Mark | null = open
      ? { tone: 'no' as Tone, word: say.text('rules.mark.notRefused') }
      : proofs.length
        ? {
            tone: 'on' as Tone,
            word: say.text('rules.mark.tried', { at: timeText(proofs[0].at) }),
          }
        : null;
    return { open, mark };
  });

  private resize?: ResizeObserver;
  private scroller: HTMLElement | null = null;
  private frame = 0;

  constructor() {
    // What stands open needs its tables, one way or the other.
    effect(
      () => {
        for (const row of this.rows()) {
          if (
            row.kind === 'api' &&
            row.open &&
            // Somebody presses for those that cost money.
            !row.api.charged &&
            this.in.book()?.tables(row.api).state === 'unread'
          ) {
            queueMicrotask(() => this.unfold.emit(row.api));
          }
        }
      },
      { allowSignalWrites: true }
    );
  }

  ngAfterViewInit(): void {
    if (typeof ResizeObserver === 'undefined') return;
    this.resize = new ResizeObserver(([{ contentRect }]) =>
      this.zone.run(() => {
        if (contentRect.width) this.width.set(contentRect.width);
        this.measure();
      })
    );
    this.resize.observe(this.host);
    this.scroller = this.host.closest<HTMLElement>('.shell-content');
    this.zone.runOutsideAngular(() =>
      this.scroller?.addEventListener('scroll', this.onScroll, {
        passive: true,
      })
    );
    queueMicrotask(() => this.measure());
  }

  ngOnDestroy(): void {
    this.resize?.disconnect();
    this.scroller?.removeEventListener('scroll', this.onScroll);
    cancelAnimationFrame(this.frame);
  }

  private onScroll = () => {
    if (this.frame || this.rows().length <= ALL_ROWS) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.measure();
    });
  };

  private measure(): void {
    const body = this.host.querySelector('tbody');
    if (!body || this.rows().length <= ALL_ROWS) return;
    // On a small screen rows are taller.
    const row = body.querySelector('tr:not(.space, .found, .note)');
    const tall = Math.round(row?.getBoundingClientRect().height ?? 0);
    if (tall && tall !== this.rowHeight()) {
      this.zone.run(() => this.rowHeight.set(tall));
    }
    const edge = this.scroller?.getBoundingClientRect().top ?? 0;
    const top = edge - body.getBoundingClientRect().top;
    const height = this.scroller?.clientHeight ?? window.innerHeight;
    const next = windowOf(this.rows().length, this.rowHeight(), top, height);
    const now = this.part();
    // Drawing again costs more than a few rows too many.
    const near = (a: number, b: number) => Math.abs(a - b) < 8;
    if (near(next.from, now.from) && near(next.to, now.to)) return;
    this.zone.run(() => this.view.set({ top, height }));
  }

  // ---- what stands in it ----

  choiceName({ groups: [group] }: RuleColumn): string {
    return this.namesIn(group);
  }

  private namesIn({ callers, name, more }: Group): string {
    const say = this.say();
    const n = callers.length;
    if (n <= FEW_NAMES) return namesOf(callers, name, say);
    return more
      ? say.text('rules.table.groupRoles', { n, role: name, more })
      : say.text('rules.table.group', { n, role: name });
  }

  private head(book: RuleBook, column: RuleColumn): Head {
    const say = this.say();
    const { groups, kind, id, pinned } = column;
    const [group] = groups;
    const open = this.openedColumns().includes(id);
    if (kind === 'others') {
      const n = groups.reduce((sum, g) => sum + (g.callers.length || 1), 0);
      const writing = groups.filter(g => writesOf(book, g) !== 0).length;
      const running = groups.filter(g => runsOf(book, g)).length;
      const names = say.text('rules.table.others', { n }, n);
      return {
        id,
        title: names,
        names,
        subs: [say.text('rules.table.eachOwn')],
        column,
        draft: false,
        pins: false,
        writesAlike: false,
        opens: true,
        open,
        foot: writing
          ? say.text('rules.table.write', { n: writing }, writing)
          : running
            ? say.text('rules.table.run', { n: running }, running)
            : say.text('rules.table.changesNothing.other'),
      };
    }
    const { callers, seats, name } = group;
    const many = callers.length || 1;
    const lines = this.how() === 'lines';
    const reads = book.apis.some(api => {
      const { verbs } = ruleOf(book, group, api);
      return api.kind === 'tables' && verbs.includes('read');
    });
    const calls =
      !reads &&
      book.apis.some(
        api => api.kind === 'whole' && ruleOf(book, group, api).verbs.length
      );
    const large = callers.length > FEW_NAMES;
    const names = this.namesIn(group);
    const title =
      lines && (reads || calls)
        ? say.text(
            `rules.table.${reads ? 'reads' : 'calls'}`,
            { who: names },
            many
          )
        : names;
    const subs: string[] = [];
    if (pinned && !lines) subs.push(say.text('rules.table.pinned'));
    else if (!seats[0].role.on) subs.push(say.text('rules.table.off'));
    else if (!callers.length) subs.push(say.text('rules.table.noKey'));
    else if (large) subs.push(say.text('rules.table.sameRights'));
    else if (callers.length > 1) {
      subs.push(say.text('rules.table.oneRole', { role: name }));
    } else {
      subs.push(
        callers[0].owner?.name ?? say.text('rules.table.role', { role: name })
      );
    }
    // An agent has the rights of the key it comes in with.
    const agents = large
      ? []
      : [
          ...new Set(
            callers.flatMap(({ name: key, through }) =>
              through.filter(agent => agent !== key)
            )
          ),
        ];
    if (agents.length) {
      subs.push(say.text('rules.table.through', { names: say.list(agents) }));
    }
    const limit = this.limitOf(book, group);
    if (limit) subs.push(limit);
    if (large && open) {
      const some = callers.slice(0, NAMED).map(caller => caller.name);
      const rest = callers.length - some.length;
      if (rest) some.push(say.text('rules.more', { n: rest }));
      subs.push(say.list(some));
    }
    // What a role allows is not what a stopped key gets.
    const still = seats[0].role.on ? callers.filter(one => !one.works) : [];
    if (still.length) {
      subs.push(
        still.length > FEW_NAMES
          ? say.text('rules.table.stoppedCount', { n: still.length })
          : say.text(
              'rules.table.stopped',
              { names: say.list(still.map(one => one.name)) },
              still.length
            )
      );
    }
    const calls7 = lines ? book.calls(callers) : null;
    if (calls7 && callers.length) {
      const n = madeOf(calls7);
      subs.push(
        say.text('rules.table.callsMade', { n: n.toLocaleString('en-US') }, n)
      );
    }
    const writes = writesOf(book, group);
    const runs = writes === 0 ? runsOf(book, group) : 0;
    const alike = sameWritesOf(book, group);
    // Narrow columns end shorter.
    const end = lines || this.narrow() ? 'rules.table' : 'rules.table.short';
    return {
      id,
      title,
      names,
      subs,
      column,
      draft: false,
      pins: !lines && !this.narrow(),
      writesAlike: !!alike,
      opens: large,
      open,
      foot: runs
        ? `${runsText(runs, say, many !== 1)}.`
        : !reads && !calls && !writes
          ? say.text('rules.table.getsNothing')
          : alike && (lines || this.narrow())
            ? say.text('rules.table.andDoes', {
                does: say.text(
                  `rules.does.${alike.join('_')}`,
                  { what: say.text('rules.table.allOfThem') },
                  many
                ),
              })
            : writes === 0
              ? say.text(`${end}.changesNothing`, {}, many)
              : writes === 'all'
                ? say.text(`${end}.writesAll`, {}, many)
                : lines || this.narrow()
                  ? say.text('rules.table.writes', { n: writes }, many)
                  : say.text(
                      `rules.table.short.writes.${many === 1 ? 'reader' : 'readers'}`,
                      { n: writes },
                      writes
                    ),
    };
  }

  /** One count for all callers of a role. Roles with equal rights can have
   *  limits of their own. */
  private limitOf(book: RuleBook, { seats }: Group): string {
    const all = seats.map(({ role }) =>
      limitsOf(book.facts.limits?.get(role.id))
    );
    const [first] = all;
    if (!all.some(({ length }) => length)) return '';
    const say = this.say();
    if (!all.every(one => JSON.stringify(one) === JSON.stringify(first))) {
      return say.text('rules.table.limits');
    }
    return first.length > 1
      ? say.text('rules.table.limit.count', { n: first.length })
      : say.text(
          `rules.table.limit.${first[0].period}`,
          { n: rateText(first[0]) },
          first[0].rate
        );
  }

  private rowView(book: RuleBook, row: RuleRow, index: number): RowView {
    const say = this.say();
    const { api } = row;
    const base = { ...EMPTY, row, index };
    if (row.kind === 'note') {
      return {
        ...base,
        head: '',
        text: say.text(`rules.table.${row.state}`),
        wrong: row.state === 'failed',
      };
    }
    if (row.kind === 'more') {
      const n = row.tables.length;
      return {
        ...base,
        head: say.text('rules.table.otherTables', { n }, n),
        cells: this.heads().map(head => this.moreCell(head, api, row.tables)),
      };
    }
    if (row.kind === 'closed') return this.closedRow(book, row, base);
    if (row.kind === 'table') {
      return {
        ...base,
        head: row.table,
        cells: this.heads().map(head =>
          this.tableCell(book, head, api, row.table, row.found)
        ),
      };
    }
    const note = this.in.notes().get(api.name);
    const about = book.about(api);
    const nobody =
      api.kind === 'whole' &&
      !book.groups.some(
        group =>
          group.callers.length > 0 && ruleOf(book, group, api).verbs.length > 0
      );
    const own = say.text(`rules.table.${this.sort(api)}`);
    let left = '';
    if (!api.on) left = say.text('rules.table.offApi');
    else if (about?.deciders.length) {
      const names = about.deciders.map(({ name }) => name);
      left = say.text('rules.table.decides', { names: say.list(names, true) });
    }
    const waiting = book.toCheck(api).now.length;
    const right = waiting
      ? say.text('rules.table.waiting', { n: waiting }, waiting)
      : nobody
        ? say.text('rules.table.noneCalls')
        : '';
    const lines = this.how() === 'lines';
    const spans = lines && (api.kind === 'tables' || nobody || !!note?.wrong);
    return {
      ...base,
      head: api.label,
      count: lines
        ? ''
        : [
            api.kind === 'whole' ? own : `${api.tables ?? ''}`,
            note?.short ?? '',
          ]
            .filter(Boolean)
            .join(', '),
      cells: spans
        ? []
        : this.heads().map(head => this.apiCell(book, head, api)),
      left: note?.left ?? left,
      right: note?.right ?? right,
      mark: note?.mark ?? null,
      wrong: !!note?.wrong,
      door: note?.door ?? null,
    };
  }

  private sort({ type, kind }: Api): 'script' | 'files' | 'web' {
    if (kind === 'tables') return 'web';
    return /node|python|php|v8/i.test(type)
      ? 'script'
      : /file|ftp|s3|blob|storage/i.test(type)
        ? 'files'
        : 'web';
  }

  private closedRow(
    book: RuleBook,
    row: Extract<RuleRow, { kind: 'closed' }>,
    base: typeof EMPTY & Pick<RowView, 'row' | 'index'>
  ): RowView {
    const say = this.say();
    const { api, table } = row;
    const proof = book.closedProof(api, table);
    // Whoever tried most in the last week.
    const refused = book.seats
      .flatMap(({ callers }) => callers)
      .map(caller => ({
        id: caller.id,
        who: caller.name,
        n: book.facts.calls?.([caller.id], api.name, table).refused ?? 0,
      }))
      .sort((a, b) => b.n - a.n)[0];
    return {
      ...base,
      head: table,
      // Pressed, it opens for whoever tried, else for the first in sight.
      who:
        (refused?.n ? book.group(refused.id)?.id : null) ??
        this.heads().find(({ column }) => column.kind === 'group')?.id ??
        '',
      text: say.text(
        this.how() === 'lines'
          ? 'rules.table.noneReads'
          : 'rules.table.noneReadsIt',
        { table }
      ),
      left: adminsText(book, say, api, table),
      right: refused?.n
        ? say.text('rules.table.refused', refused, refused.n)
        : '',
      mark: !proof
        ? null
        : proof.result === 'as-said'
          ? {
              tone: 'on',
              word: say.text('rules.mark.tried', { at: timeText(proof.at) }),
            }
          : { tone: 'no', word: say.text('rules.mark.notRefused') },
    };
  }

  private bookOf(head: Head): RuleBook {
    return (
      (head.draft ? this.in.draft()?.book : this.in.book()) ??
      (this.in.book() as RuleBook)
    );
  }

  private label(head: Head, rule: Rule, api: Api): string {
    return ruleText(
      this.bookOf(head),
      rule,
      api,
      this.say(),
      head.column.groups[0]
    );
  }

  /** "3 callers", of those that stand in one column together. */
  private together(
    head: Head,
    reaching: Group[],
    where: string,
    named = false
  ): CellView {
    const say = this.say();
    const n = reaching.reduce((sum, g) => sum + (g.callers.length || 1), 0);
    const names = reaching.flatMap(g =>
      g.callers.length ? g.callers.map(({ name }) => name) : g.name
    );
    const word = !n
      ? ''
      : named && names.length <= 3
        ? names.join(', ')
        : say.text('rules.table.callers', { n }, n);
    return {
      word,
      ...NOTHING_BESIDE,
      mark: null,
      quiet: true,
      label: `${where}: ${word || say.text('rules.table.nobody')}`,
      who: head.id,
    };
  }

  private apiCell(_: RuleBook, head: Head, api: Api): CellView {
    const book = this.bookOf(head);
    const say = this.say();
    if (head.column.kind === 'others') {
      return this.together(
        head,
        reachingOf(book, head.column, api, null),
        api.label
      );
    }
    const rule = ruleOf(book, head.column.groups[0], api);
    const mark = markOf(rule, say);
    let word = '';
    if (rule.verbs.length) {
      if (!rule.span) word = say.text('rules.table.word.call');
      else {
        const { read } = rule.span.counts;
        const of = rule.span.of ?? api.tables;
        word =
          read === 0
            ? say.text('rules.table.word.write')
            : read === 'all'
              ? say.text('rules.table.every')
              : of === null
                ? say.text('rules.table.some', { n: read })
                : read >= of
                  ? say.text('rules.table.all', { n: read })
                  : say.text('rules.table.of', { n: read, of });
      }
    } else if (rule.span?.other) word = say.text('rules.table.word.run');
    return {
      word,
      ...NOTHING_BESIDE,
      mark,
      quiet: true,
      label: this.label(head, rule, api),
      who: head.column.groups[0].id,
    };
  }

  private moreCell(head: Head, api: Api, tables: string[]): CellView {
    const book = this.bookOf(head);
    const say = this.say();
    const reading = head.column.groups.filter(group =>
      tables.some(table =>
        ruleOf(book, group, api, table).verbs.includes('read')
      )
    );
    if (head.column.kind === 'others') {
      return this.together(head, reading, api.label);
    }
    const n = reading.length
      ? tables.filter(table =>
          ruleOf(book, reading[0], api, table).verbs.includes('read')
        ).length
      : 0;
    const word = n ? say.text('rules.table.of', { n, of: tables.length }) : '';
    return {
      word,
      ...NOTHING_BESIDE,
      mark: null,
      quiet: true,
      label: `${head.title}: ${n} / ${tables.length}`,
      who: head.column.groups[0].id,
    };
  }

  private tableCell(
    _: RuleBook,
    head: Head,
    api: Api,
    table: string,
    found: boolean
  ): CellView {
    const book = this.bookOf(head);
    const say = this.say();
    if (head.column.kind === 'others') {
      return this.together(
        head,
        reachingOf(book, head.column, api, table),
        table,
        found
      );
    }
    const [group] = head.column.groups;
    const rule = ruleOf(book, group, api, table);
    const lines = this.how() === 'lines';
    const mark = lines ? markBeside(rule, say) : markOf(rule, say);
    const may = rule.verbs.length > 0;
    const reads = rule.verbs.includes('read');
    return {
      word: !may
        ? ''
        : lines
          ? table
          : found
            ? head.title
            : say.text(`rules.table.word.${reads ? 'read' : 'write'}`),
      ...(may && (lines || found)
        ? this.beside(book, rule, api, head.writesAlike, mark)
        : { small: '', soft: may ? this.covered(book, rule, api, true) : '' }),
      mark,
      // Green is explained once below the table; the others say it here.
      quiet: mark?.tone === 'on' || (!lines && !found),
      label: this.label(head, rule, api),
      who: group.id,
    };
  }

  /** What is remarkable about a table somebody reads. */
  private beside(
    book: RuleBook,
    rule: Rule,
    api: Api,
    writesAlike: boolean,
    mark: ReturnType<typeof markOf>
  ): Pick<CellView, 'small' | 'soft'> {
    const say = this.say();
    const { verbs, rows, values } = rule;
    const parts: string[] = [];
    const also = WRITES.filter(verb => verbs.includes(verb));
    if (also.length && !writesAlike) {
      parts.push(
        verbs.includes('read')
          ? say.text(`rules.table.also.${also.join('_')}`)
          : say.text('rules.table.word.write')
      );
    }
    if (rows === 'filtered') parts.push(say.text('rules.table.someRows'));
    if (values?.real.length) {
      parts.push(
        say.text('rules.table.withReal', {
          kinds: kindsInShort(values.real, say),
        })
      );
    }
    // The mark says it, unless it has something else to say.
    const open = values?.open.length ?? 0;
    const undecided = open && say.text('rules.mark.open', { n: open }, open);
    if (undecided && mark?.word !== undecided) parts.push(undecided);
    const held = values?.held.length ?? 0;
    if (held) parts.push(say.text('rules.table.waits', { n: held }, held));
    const left = values?.left?.length ?? 0;
    if (left) parts.push(say.text('rules.table.left', { n: left }, left));
    return { small: parts.join(', '), soft: this.covered(book, rule, api) };
  }

  /** "3 columns covered", or shorter where columns are narrow. */
  private covered(book: RuleBook, rule: Rule, api: Api, short = false): string {
    const n = coveredColumns(book, rule, api);
    if (!n) return '';
    const key = short ? 'fewCovered' : 'columnsCovered';
    return this.say().text(`rules.table.${key}`, { n }, n);
  }

  /** The cell that stands open above, as it is found in the rows. */
  private openAt = computed(() => {
    const [at, book] = [this.in.at(), this.in.book()];
    return at && book
      ? { api: at.api.id, table: at.table, who: book.group(at.who)?.id }
      : null;
  });

  /** A row with it: between two strong lines. */
  isOpen({ row }: RowView): boolean {
    const at = this.openAt();
    return (
      !!at &&
      at.api === row.api.id &&
      row.kind !== 'more' &&
      row.kind !== 'note' &&
      at.table === ('table' in row ? row.table : null)
    );
  }

  isAt(view: RowView, cell: CellView): boolean {
    return this.isOpen(view) && this.openAt()?.who === cell.who;
  }

  // ---- what one can do ----

  toggleApi(api: Api): void {
    this.turned.update(turned => {
      const next = new Set(turned);
      if (!next.delete(api.id)) next.add(api.id);
      return next;
    });
  }

  toggleColumn({ id }: Head): void {
    this.openedColumns.update(opened =>
      opened.includes(id) ? opened.filter(one => one !== id) : [...opened, id]
    );
  }

  choose(index: string): void {
    this.first.set(+index);
  }

  press({ row }: RowView, cell: CellView, head: Head): void {
    if (head.column.kind === 'others') {
      this.toggleColumn(head);
      return;
    }
    if (row.kind === 'more') {
      this.toggleApi(row.api);
      return;
    }
    this.open(row.api, 'table' in row ? row.table : null, cell.who);
  }

  open(api: Api, table: string | null, who: string): void {
    this.opened.emit({ api, table, who });
  }

  /** Arrows move, letters open; Enter and Space press the button in focus,
   *  which the browser does by itself. */
  keydown(event: KeyboardEvent): void {
    const target = event.target as HTMLElement;
    const cell = target.closest<HTMLElement>('[data-r]');
    if (!cell || event.ctrlKey || event.metaKey || event.altKey) return;
    const row = +(cell.dataset['r'] ?? 0);
    const col = +(cell.dataset['c'] ?? 0);
    const last = this.heads().length;
    const moves: Record<string, [number, number]> = {
      ArrowUp: [row - 1, col],
      ArrowDown: [row + 1, col],
      ArrowLeft: [row, col - 1],
      ArrowRight: [row, col + 1],
      Home: [row, 0],
      End: [row, last],
    };
    const to = moves[event.key];
    if (to) {
      event.preventDefault();
      this.go(to[0], Math.max(0, Math.min(last, to[1])), event.key);
      return;
    }
    const letter = event.key.toLowerCase();
    if (!this.letters()) return;
    if (letter === 'o') {
      event.preventDefault();
      target.click();
    } else if (letter === 'p' && col > 0) {
      const head = this.heads()[col - 1];
      if (!head || head.draft || head.column.kind === 'others') return;
      event.preventDefault();
      this.pin.emit({ id: head.id, on: !head.column.pinned });
    }
  }

  /** Letters can be switched off for one person, in the account menu. */
  letters(): boolean {
    return localStorage.getItem('ui_letters') !== 'off';
  }

  private go(row: number, col: number, key: string): void {
    if (row < 0 || row >= this.rows().length) return;
    const find = (c: number) =>
      this.host.querySelector<HTMLElement>(`[data-r="${row}"][data-c="${c}"]`);
    const step = key === 'ArrowUp' ? -1 : 1;
    const { from, to } = this.part();
    if (row < from || row >= to) {
      // A place that is not drawn: scroll there first.
      this.scroller?.scrollBy({ top: step * this.rowHeight() * 10 });
      this.measure();
    }
    // A line without cells has only its name.
    const target = find(col) ?? find(0);
    if (!target) {
      if (key.startsWith('Arrow')) this.go(row + step, col, key);
      return;
    }
    target.focus();
    target.scrollIntoView({ block: 'nearest' });
  }

  focused(row: string, col: number): void {
    const now = this.stop();
    if (now.row !== row || now.col !== col) this.stop.set({ row, col });
  }

  tab(row: RowView, col: number): 0 | -1 {
    const at = this.stopAt();
    return at.index === row.index && at.col === col ? 0 : -1;
  }

  /** Back to the cell that was open. */
  focusStop(): void {
    this.host.querySelector<HTMLElement>('[data-r][tabindex="0"]')?.focus();
  }

  byId = (_: number, item: { id: string }) => item.id;
  byWord = (_: number, { word }: Mark) => word;
  byRow = (_: number, { row }: RowView) => row.id;
  byPlace = (index: number) => index;
}
