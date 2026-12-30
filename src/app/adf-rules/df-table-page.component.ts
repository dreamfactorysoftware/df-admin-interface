import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  Input,
  computed,
  inject,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { catchError, combineLatest, of, startWith, switchMap } from 'rxjs';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { DfWhoReadsService } from '../shared/access/who-reads.service';
import { agentsWithKeys } from '../shared/access/who-reads';
import { adminsText } from '../shared/rules/admins';
import { DfCoveredComponent } from '../shared/rules/df-covered.component';
import { DfMarkComponent } from '../shared/rules/df-mark.component';
import { DfRulesService } from '../shared/rules/df-rules.service';
import { madeOf } from '../shared/rules/rule-calls';
import type { Group } from '../shared/rules/rule-groups';
import { ruleOf } from '../shared/rules/rule-rows';
import { namesOf } from '../shared/rules/rule-text';
import type { Rule } from '../shared/rules/rules.types';
import { sayOf } from '../shared/rules/say';
import {
  Mark,
  kindName,
  kindNames,
  markOf,
  timeText,
  withoutReason,
} from '../shared/rules/sentence';
import { DfBackComponent } from '../shared/shell/df-back.component';
import {
  BackTo,
  DfPageNameService,
} from '../shared/shell/df-page-name.service';
import { CallerColumnsService } from '../shared/rules/caller-columns.service';
import {
  Door,
  callsDoor,
  columnsDoor,
  reasonDoor,
  rulesDoor,
  showDoor,
} from '../shared/shell/doors';
import { DfMayOpenService } from '../shared/shell/may-open.service';
import { foundText } from './situation';

const REVIEW = '/api-security/data-masking';
/** Callers side by side; the others stand below by name. */
const MOST = 4;
const OTHER_TABLES = 24;

interface Reader {
  id: string;
  name: string;
  notes: string[];
  mark: Mark | null;
  why: Door | null;
  /** Where its columns are chosen; null where none waits for a decision. */
  columns: Door | null;
}

interface CellView {
  who: string;
  /** Null: nothing of it arrives. */
  bar: 'covered' | 'hidden' | null;
  word: string;
  mark: Mark | null;
}

interface Row {
  name: string;
  kind: string;
  chars: number;
  cells: CellView[];
}

/**
 * One table and everybody who reads it, column by column. No value of the
 * database is on this page: black is covered, hatched is real and not shown
 * here.
 */
@Component({
  selector: 'df-table-page',
  standalone: true,
  imports: [
    NgFor,
    NgIf,
    MatButtonModule,
    RouterLink,
    TranslocoPipe,
    DfCoveredComponent,
    DfBackComponent,
    DfMarkComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './df-table-page.component.html',
  styleUrls: ['./df-table-page.component.scss'],
})
export class DfTablePageComponent {
  readonly rules = inject(DfRulesService);
  private may = inject(DfMayOpenService);
  private mine = inject(CallerColumnsService);
  private whoReads = inject(DfWhoReadsService);
  private transloco = inject(TranslocoService);
  private service = signal('');
  readonly name = signal('');

  constructor() {
    this.rules.countAgain();
  }

  @Input({ required: true }) set api(api: string) {
    this.service.set(api);
  }
  @Input({ required: true }) set table(table: string) {
    this.name.set(table);
  }

  private say = computed(() => sayOf(this.transloco));
  private full = computed(() => this.may.who() === 'admin');

  readonly page = inject(DfPageNameService);
  /** Where nobody knows which page one came from. */
  readonly above: BackTo = { key: 'nav.home.header', ...rulesDoor() };
  readonly book = this.rules.book;
  readonly of = computed(() => this.book()?.api(this.service()) ?? null);
  readonly state = computed(() => {
    const api = this.of();
    if (!api) return this.rules.reading() && !this.book() ? 'reading' : 'gone';
    const { state, names } = this.rules.tables(api);
    if (state === 'failed') return 'failed';
    if (state === 'unread' && api.charged) return 'unread';
    if (state !== 'ready') return 'reading';
    return names.includes(this.name()) ? 'ready' : 'gone';
  });
  readonly closed = computed(() => {
    const [book, api] = [this.book(), this.of()];
    return !!book && !!api && book.closed(api, this.name());
  });
  private found = computed(() => {
    const [book, api] = [this.book(), this.of()];
    return book && api ? foundText(book, api, this.name(), this.say()) : null;
  });
  readonly headline = computed(() => this.found()?.text ?? this.name());
  /** Green only when everybody was tried here. */
  readonly mark = computed((): Mark | null => {
    const [book, api] = [this.book(), this.of()];
    const proof = this.closed() && api && book?.closedProof(api, this.name());
    if (!proof) {
      return this.found()?.open
        ? { tone: 'un', word: this.say().text('rules.mark.noReason') }
        : null;
    }
    const bad = proof.result === 'not-refused';
    return {
      tone: bad ? 'no' : 'on',
      word: bad
        ? this.say().text('rules.mark.notRefused')
        : this.say().text('rules.mark.tried', { at: timeText(proof.at) }),
    };
  });
  private everybody = toSignal(
    combineLatest([toObservable(this.service), toObservable(this.name)]).pipe(
      switchMap(([service, table]) =>
        service && table
          ? this.whoReads.live(service, table).pipe(
              startWith(null),
              catchError(() => of(null))
            )
          : of(null)
      )
    )
  );
  /** AI agents that come in with a key, which is what stands in the table. */
  private agents = computed(() => {
    const readers = this.everybody();
    const say = this.say();
    return readers
      ? agentsWithKeys(readers).map(({ name, keys, sight }) => {
          const gets = `rules.tableView.gets.${sight}`;
          const main = say.text(
            'rules.tableView.agent',
            { who: name, keys: say.list(keys) },
            keys.length
          );
          return say.has(gets) ? `${main}, ${say.text(gets)}.` : `${main}.`;
        })
      : [];
  });
  /** What it holds, and who reads it beside the callers below. */
  readonly about = computed(() => {
    const [book, api, say] = [this.book(), this.of(), this.say()];
    if (!book || !api) return '';
    const kinds = book.kinds(api, this.name());
    const admins = adminsText(book, say, api, this.name());
    return [
      kinds.length &&
        say.text('rules.tableView.holds', { kinds: kindNames(kinds, say) }),
      ...this.agents(),
      admins && `${admins}.`,
    ]
      .filter(Boolean)
      .join(' ');
  });

  private readers = computed<Array<{ group: Group; rule: Rule }>>(() => {
    const [book, api] = [this.book(), this.of()];
    if (!book || !api) return [];
    return book.groups
      .map(group => ({ group, rule: ruleOf(book, group, api, this.name()) }))
      .filter(({ rule }) => rule.verbs.length)
      .sort(
        (a, b) => +!!b.rule.values?.real.length - +!!a.rule.values?.real.length
      );
  });
  readonly shown = computed<Reader[]>(() => {
    const [book, api, say] = [this.book(), this.of(), this.say()];
    if (!book || !api) return [];
    return this.readers()
      .slice(0, MOST)
      .map(({ group, rule }): Reader => {
        // Of this table, not all that these callers do.
        const calls = book.calls(group.callers, api, this.name());
        const n = calls ? madeOf(calls) : null;
        const writes = rule.verbs.filter(verb => verb !== 'read').join('_');
        return {
          id: group.id,
          name: namesOf(group.callers, group.name, say),
          notes: [
            writes && say.text(`rules.table.also.${writes}`),
            rule.rows === 'filtered' && say.text('rules.table.someRows'),
            !group.callers.length
              ? say.text('rules.table.noKey')
              : n !== null &&
                (n
                  ? say.text(
                      'rules.tableView.calls',
                      { n: n.toLocaleString('en-US') },
                      n
                    )
                  : say.text('rules.tableView.noCalls')),
          ].filter((note): note is string => !!note),
          mark: markOf(rule, say),
          why:
            this.full() && withoutReason(rule).length
              ? reasonDoor({
                  caller: rule.who,
                  api: api.name,
                  table: this.name(),
                })
              : null,
          columns:
            this.undecided() &&
            this.full() &&
            group.callers.length &&
            this.mine.there()
              ? columnsDoor({
                  caller: group.callers[0].id,
                  api: api.name,
                  table: this.name(),
                })
              : null,
        };
      });
  });
  readonly more = computed(() => {
    const names = this.readers()
      .slice(MOST)
      .map(({ group }) => namesOf(group.callers, group.name, this.say()));
    return names.length
      ? this.say().text('rules.tableView.also', {
          names: this.say().list(names),
        })
      : '';
  });

  private columns = computed(() => {
    const [values, api] = [this.book()?.facts.values, this.of()];
    return api && values?.columns
      ? values.columns(api.name, this.name())
      : null;
  });
  /** Null while it is not known what is personal here. */
  readonly rows = computed<Row[] | null>(() => {
    const say = this.say();
    const readers = this.readers().slice(0, MOST);
    // Said once in full, then in one word.
    let said = false;
    const [book, api] = [this.book(), this.of()];
    const now = new Set(
      book && api
        ? book.toCheck(api, this.name()).now.map(one => one.column)
        : []
    );
    const realWord = () => {
      const key = said ? 'realToo' : 'real';
      said = true;
      return say.text(`rules.tableView.${key}`);
    };
    return (
      this.columns()?.map(
        ({ column, kind, settled, gets }): Row => ({
          name: column,
          kind: kind ? kindName(kind, say) : '',
          chars: Math.min(18, Math.max(6, column.length)),
          cells: readers.map(({ group, rule }): CellView => {
            const got = rule.verbs.includes('read') ? gets(rule.who) : null;
            const view = { who: group.id, bar: null, word: '', mark: null };
            if (!got) return view;
            const open = {
              tone: 'un' as const,
              word: say.text('arrives.undecided'),
            };
            if (got.way !== 'stored') {
              return {
                ...view,
                bar: got.way === 'covered' ? 'covered' : null,
                word: say.text(`arrives.${got.way}`),
                mark: kind || settled || got.chosen ? null : open,
              };
            }
            return {
              ...view,
              bar: 'hidden',
              word: realWord(),
              // As many as the button counts.
              mark: !kind
                ? now.has(column)
                  ? open
                  : null
                : withoutReason(rule).includes(kind)
                  ? { tone: 'un', word: say.text('rules.mark.noReason') }
                  : null,
            };
          }),
        })
      ) ?? null
    );
  });
  /** Undecided columns that reach somebody. */
  readonly undecided = computed(() => {
    const [book, api] = [this.book(), this.of()];
    return book && api ? book.toCheck(api, this.name()).now.length : 0;
  });
  readonly reviews = computed(() => this.may.mayOpen(REVIEW));
  readonly review = REVIEW;
  /** Who decides, for the button that asks. */
  readonly decider = computed(() => {
    const [book, api] = [this.book(), this.of()];
    return (api && book?.about(api)?.deciders[0]?.name) ?? '';
  });
  readonly ask = computed(() =>
    reasonDoor({ api: this.service(), table: this.name() })
  );
  readonly show = computed(() =>
    showDoor({ api: this.service(), table: this.name() })
  );
  readonly calls = computed(() => {
    const door = callsDoor({ api: this.service(), table: this.name() });
    return this.may.mayOpen(door.path) ? door : null;
  });
  readonly others = computed(() => {
    const api = this.of();
    const names = api
      ? this.rules.tables(api).names.filter(name => name !== this.name())
      : [];
    return {
      names: names.slice(0, OTHER_TABLES),
      more: names.length - OTHER_TABLES,
    };
  });

  again(): void {
    const api = this.of();
    if (api) this.rules.readTables(api, true);
  }

  byId = (_: number, { id }: Reader) => id;
  byName = (_: number, { name }: Row) => name;
  byPlace = (index: number) => index;
}
