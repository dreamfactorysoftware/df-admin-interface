import { NgFor, NgIf, SlicePipe } from '@angular/common';
import { DfRealValuesService } from '../access/df-real-values.service';
import { hasTools } from '../access/access-words';
import { DfApiLookupService } from '../components/df-scope-map/api-lookup.service';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  OnInit,
  Output,
  SimpleChanges,
  inject,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { Params, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import {
  Observable,
  Subscription,
  catchError,
  forkJoin,
  map,
  of,
  switchMap,
  take,
} from 'rxjs';
import { reaches } from '../access/access-rule';
import type { Caller } from '../access/access.types';
import { DfCallersService } from '../access/df-callers.service';
import { DfSkeletonComponent } from '../components/df-skeleton/df-skeleton.component';
import { MOST_REASON } from '../components/df-undo/df-undo.component';
import { DfMailComponent } from '../components/df-mail/df-mail.component';
import { DfNewsService } from '../news/df-news.service';
import { countText } from './call-counts';
import type { ChangeFilter, LoggedChange, Page, Press } from './calls.types';
import {
  ChangeRow,
  Names,
  andList,
  changeLink,
  changeRows,
  changeTitle,
  changedBy,
} from './change-words';
import {
  atItsPage,
  became,
  ifUndone,
  insteadOfUndo,
  takesAway,
  usersWords,
  whoUses,
} from './if-undone';
import {
  inOrder,
  originWords,
  pressWords,
  undoneWords,
  whyNot,
  withoutUndos,
} from './press-words';
import { normalizeError } from '../utilities/app-error';
import { DfUserDataService } from '../services/df-user-data.service';
import { DfCallsService } from './df-calls.service';
import { periodWith } from './nearest-calls';
import { inText, shortTime } from './when';

interface Line {
  press: Press;
  who: string | null;
  /** Interface, API or command line, where that is not said already. */
  from: string;
  title: string;
  name: string;
  /** Name in the address of an API, where people call it otherwise. */
  address: string;
  /** Behind the name, where the change is a sentence. */
  after: string;
  link: string | null;
  details: string[];
  /** What is so once it is taken back, or why it cannot be. */
  ifUndone: string;
  /** The same with everything it takes back, once the line is opened. */
  undoesAll: string;
  /** Words of a link to where it can be taken back instead. */
  atPage: string;
  page: string | null;
  /** There is more to see than the line says. */
  opens: boolean;
  canUndo: boolean;
  /** In place of the button, once it was taken back. */
  undone: string;
  when: string;
  /** Said above the first line that is older than the log. */
  before?: string;
}

/** The opened line. */
interface Opened {
  id: number;
  /** What changed in each record. */
  parts: Array<{ name: string; action: string; rows: ChangeRow[] }>;
  whyNot: string;
  /** Whom it concerns, as things are now; empty where that is not known. */
  concerns: string;
}

const PAGE = 50;
const DETAILS = 4;
const MOST = 200;

/**
 * Who changed what, newest first, with old and new value in words. What one
 * press did is one line with one Undo. Deleted records are included. A line
 * opens to a table with before and after. At the end is what other records
 * tell of the time before the log.
 *
 * Inputs
 * - `filter`  what to ask the server for (see ChangeFilter); pass a new object
 *             to read again. `type` with `recordId` gives one record.
 * - `only`    a test the server cannot do; it reads on until enough pass.
 * - `version` raise it to read again.
 * - `several` name the reader, too.
 *
 * Outputs
 * - `counted`    how many lines there are.
 * - `available`  false: this server keeps no such log and nothing is drawn, so
 *                the page shows what it can say without. True once it is read.
 */
@Component({
  selector: 'df-changes',
  standalone: true,
  imports: [
    TranslocoPipe,
    NgFor,
    NgIf,
    SlicePipe,
    MatButtonModule,
    RouterLink,
    DfSkeletonComponent,
    DfMailComponent,
  ],
  templateUrl: './df-changes.component.html',
  styleUrls: ['./calls-list.scss', './df-changes.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DfChangesComponent implements OnInit, OnChanges, OnDestroy {
  @Input() filter: ChangeFilter = {};
  @Input() only?: (change: LoggedChange) => boolean;
  @Input() version = 0;
  /** There are several administrators: one's own changes carry the name. */
  @Input() several = false;
  // Later: a missing log is known at once, while the page is being drawn.
  @Output() available = new EventEmitter<boolean>(true);
  /** How many are in the list; `more` when older ones follow. */
  @Output() counted = new EventEmitter<{ n: number; more: boolean }>(true);

  private calls = inject(DfCallsService);
  private user = inject(DfUserDataService);
  private callers = inject(DfCallersService);
  private news = inject(DfNewsService);
  private lookup = inject(DfApiLookupService);
  private servers = new Set<string>();
  private labels = new Map<string, string>();
  private values = inject(DfRealValuesService);
  private byCaller = false;
  private canGrant = false;
  private cdr = inject(ChangeDetectorRef);

  state: 'loading' | 'ready' | 'failed' | 'gone' = 'loading';
  lines: Line[] = [];
  none = '';
  note = '';
  /** In place of an empty list: the last change before that time, and those
   *  that the filter leaves out. */
  nearest: Array<{ text: string; params: Params }> = [];
  older = false;
  olderFailed = false;
  reading = false;

  /** The one that waits for a second press: there is room to say why, and it
   *  stands there what else goes. */
  asking: { id: number; text: string } | null = null;
  /** Why, as typed so far. */
  reason = '';
  readonly mostReason = MOST_REASON;
  /** The change that is being taken back. */
  undoing: number | null = null;
  /** Why that did not work. */
  wrong: { id: number; text: string } | null = null;

  private started = false;
  /** Whom an undo would hit. Null while that is not known. */
  private keys: Caller[] | null = null;
  private naming = new Subscription();
  private rows: Press[] = [];
  /** `only` turned some down. */
  private leftOut = false;
  private page: Page<Press> = { rows: [], before: null };
  private roles = new Map<number, string>();
  /** Where an API opens depends on its type. */
  private apiLink?: (name: string) => string | null;
  opened: Opened | null = null;
  private names: Names = { role: () => null };
  private opening = new Subscription();
  private reads = new Subscription();

  ngOnInit(): void {
    this.started = true;
    this.naming = this.callers
      .all()
      .pipe(catchError(() => of(null)))
      .subscribe(callers => {
        this.keys = callers;
        if (this.state === 'ready') this.draw();
      });
    this.load();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (!this.started) return;
    if (changes['filter'] || changes['only'] || changes['version']) {
      this.load(!changes['filter'] && !changes['only']);
    } else if (this.state === 'ready') {
      this.draw();
    }
  }

  ngOnDestroy(): void {
    this.reads.unsubscribe();
    this.opening.unsubscribe();
    this.naming.unsubscribe();
  }

  load(quietly = false): void {
    this.reads.unsubscribe();
    this.reads = new Subscription();
    this.olderFailed = false;
    this.reading = false;
    this.nearest = [];
    this.asking = null;
    this.close();
    if (!quietly) this.state = 'loading';
    this.cdr.markForCheck();
    this.reads.add(
      this.read().subscribe({
        next: page => {
          if (page) {
            this.page = page;
            this.rows = page.rows;
            this.state = 'ready';
            this.draw();
            this.lookBack();
          } else {
            this.state = 'gone';
          }
          this.available.emit(!!page);
          this.cdr.markForCheck();
        },
        error: () => {
          this.state = 'failed';
          this.cdr.markForCheck();
        },
      })
    );
  }

  readOlder(): void {
    if (this.reading) return;
    this.reading = true;
    this.olderFailed = false;
    const done = (page: Page<Press> | null) => {
      this.reading = false;
      if (page) {
        this.page = { ...this.page, before: page.before };
        this.rows = [...this.rows, ...page.rows];
        this.draw();
      } else {
        this.olderFailed = true;
      }
      this.cdr.markForCheck();
    };
    this.reads.add(
      this.read(this.page.before ?? undefined).subscribe({
        next: done,
        error: () => done(null),
      })
    );
  }

  private lookBack(): void {
    const { since, ...asked } = this.filter;
    const filter = { ...asked, until: undefined };
    if (this.lines.length || this.older || this.leftOut || !since) return;
    const read = (asked: ChangeFilter) =>
      this.calls.changes(asked).pipe(catchError(() => of(null)));
    this.reads.add(
      forkJoin([
        read({ ...filter, limit: 1 }),
        filter.type || filter.actorId ? read({ since, limit: MOST }) : of(null),
      ]).subscribe(([before, others]) => {
        const last = before?.rows[0];
        const days = last && periodWith(last.at);
        const n = others?.rows.length;
        this.nearest = [
          ...(last && days
            ? [
                {
                  text: `Last change ${inText(last.at)}: ${changeTitle(last).toLowerCase()} ${last.name}`,
                  params: { days: days === 7 ? null : days, since: null },
                },
              ]
            : []),
          ...(n
            ? [
                {
                  text: `${countText(n, others.before !== null)} other ${n === 1 ? 'change' : 'changes'}`,
                  params: { type: null, by: null },
                },
              ]
            : []),
        ];
        this.cdr.markForCheck();
      })
    );
  }

  toggle({ press }: Line): void {
    const same = this.opened?.id === press.id;
    this.close();
    if (same) return;
    const entries = inOrder(press.entries);
    this.opened = {
      id: press.id,
      parts: entries
        .map(change => ({
          name:
            entries.length > 1 ? `${changeTitle(change)} ${change.name}` : '',
          action: change.action,
          rows: changeRows(change, this.names),
        }))
        // One of several stays with its name alone: the closed line has it too.
        .filter(({ name, rows }) => name || rows.length),
      whyNot: whyNot(press),
      concerns: '',
    };
    const [change] = entries;
    if (change.action === 'deleted' || !concernsKeys(change)) return;
    this.opening = this.callers
      .all()
      .pipe(
        take(1),
        catchError(() => of(null))
      )
      .subscribe(callers => {
        if (this.opened && callers) {
          this.opened.concerns = concerned(change, callers);
        }
        this.cdr.markForCheck();
      });
  }

  private close(): void {
    this.opening.unsubscribe();
    this.opened = null;
  }

  undo({ press }: Line, reason = ''): void {
    if (this.undoing !== null) return;
    if (this.asking?.id !== press.id) {
      this.asking = { id: press.id, text: this.beforeUndo(press) };
      this.reason = '';
      this.wrong = null;
      return;
    }
    this.undoing = press.id;
    this.wrong = null;
    const undo$ = this.calls.undo(press, reason.trim());
    (press.entries.some(({ type }) => type === 'masking')
      ? this.values.undoLogged(undo$)
      : undo$
    ).subscribe({
      next: () => {
        this.undoing = null;
        this.asking = null;
        this.load(true);
      },
      error: (error: unknown) => {
        this.undoing = null;
        const { message, status } = normalizeError(error);
        this.wrong = {
          id: press.id,
          text:
            status === 409
              ? reasonOf(error, press) ||
                'This was changed again since, so it cannot be undone here.'
              : message,
        };
        this.cdr.markForCheck();
      },
    });
  }

  /** Everything it takes back, and who loses something by it. */
  private beforeUndo(press: Press): string {
    const users = takesAway(press) ? (whoUses(press, this.keys) ?? []) : [];
    const hit = users.length
      ? `${andList(users)} ${users.length === 1 ? 'gets' : 'get'} less from then on.`
      : '';
    return [ifUndone(press, this.names, true), hit].filter(Boolean).join(' ');
  }

  private read(before?: number): Observable<Page<Press> | null> {
    const { filter: asked, only: test } = this;
    if (before === undefined) this.leftOut = false;
    const only =
      test &&
      ((press: Press) => {
        const fits = press.entries.some(test);
        this.leftOut ||= !fits;
        return fits;
      });
    const want = asked.limit ?? PAGE;
    return this.calls
      .collect(
        paging =>
          this.calls.presses({
            ...asked,
            ...paging,
            older: paging.before === undefined || undefined,
          }),
        want,
        {
          before,
          only,
        }
      )
      .pipe(
        switchMap(page =>
          this.loadNames(
            [...(page?.rows ?? []), ...(page?.older?.rows ?? [])].flatMap(
              ({ entries }) => entries
            )
          ).pipe(map(() => page))
        )
      );
  }

  /** Names for numbers, read only when a change needs them. */
  private loadNames(rows: LoggedChange[]): Observable<unknown> {
    const roles = rows.some(row =>
      row.changes.some(({ field }) => field === 'role_id')
    );
    const apis = rows.some(({ type }) =>
      ['api', 'mcp', 'charged_rows'].includes(type)
    );
    const access = rows.some(row =>
      row.changes.some(({ field }) => field === 'access')
    );
    return forkJoin([
      rows.some(({ type }) => type === 'masking')
        ? this.values.read().pipe(
            take(1),
            map(values => {
              this.byCaller = !!values?.byCaller;
              this.canGrant = !!values?.canGrant;
            })
          )
        : of(null),
      access || apis
        ? this.lookup.apis().pipe(
            take(1),
            map(all => {
              for (const { name, type, label } of all) {
                this.labels.set(name, label);
                if (hasTools(type)) this.servers.add(name);
              }
            }),
            catchError(() => of(null))
          )
        : of(null),
      roles && !this.roles.size
        ? this.callers.all().pipe(
            take(1),
            map(all => {
              for (const { roleId, roleName } of all) {
                if (roleId && roleName) this.roles.set(roleId, roleName);
              }
            }),
            catchError(() => of(null))
          )
        : of(null),
      apis && !this.apiLink
        ? this.news.apiLinks().pipe(
            take(1),
            map(link => (this.apiLink = link)),
            catchError(() => of(null))
          )
        : of(null),
    ]);
  }

  private draw(): void {
    const now = new Date();
    const me = this.user.userData?.id;
    const entries = this.rows.flatMap(press => press.entries);
    const names: Names = {
      role: (id: number) =>
        this.roles.get(id) ??
        // A deleted one still has its name in its own changes.
        entries.find(r => r.type === 'role' && Number(r.recordId) === id)
          ?.name ??
        null,
      byCaller: this.byCaller,
      hasTools: (api: string) =>
        this.servers.has(api) ||
        entries.some(({ type, name }) => type === 'mcp' && name === api),
    };
    this.names = names;
    const { older } = this.page;
    const only = (press: Press) =>
      press.entries.some(this.only ?? (() => true));
    // They follow the last entry of the log.
    const known = this.page.before === null ? older?.rows.filter(only) : [];
    const all = withoutUndos([...this.rows, ...(known ?? [])]);
    // What is gone cannot be opened from its earlier changes either.
    const gone = new Set(
      [...this.rows, ...(known ?? [])]
        .flatMap(press => press.entries)
        .filter(({ action }) => action === 'deleted')
        .map(({ type, recordId }) => `${type}/${recordId}`)
    );
    this.lines = all.map((press, i): Line => {
      const canUndo =
        !press.undoes &&
        !press.undone &&
        !!press.undo?.possible &&
        (!press.undo.needsSuperAdmin || this.canGrant);
      const words = pressWords(press, names);
      const { name } = words;
      const said = became(press, names);
      const details = said?.rest ?? words.details;
      const [change] = inOrder(press.entries);
      const known = !gone.has(`${change.type}/${change.recordId}`);
      const page = !known
        ? null
        : ['api', 'charged_rows'].includes(change.type) &&
            change.action !== 'deleted'
          ? (this.apiLink?.(change.name) ?? null)
          : changeLink(change);
      const atPage = page ? atItsPage(press) : '';
      const label =
        name === change.name && ['api', 'mcp'].includes(change.type)
          ? this.labels.get(name)
          : '';
      const users = usersWords(press, whoUses(press, this.keys));
      const undoes = (whole: boolean) =>
        [ifUndone(press, names, whole), users].filter(Boolean).join(' ');
      const instead = insteadOfUndo(press, all.slice(0, i), date =>
        inText(date, now)
      );
      return {
        press,
        who: changedBy({ ...change, ...press }, me, this.several),
        from:
          ['console', 'scan'].includes(press.via ?? '') ||
          // Who did it says so.
          ['others_covered', 'ai_client'].includes(press.origin ?? '')
            ? ''
            : originWords(press.origin),
        title: said?.before ?? words.title,
        name: label || name,
        address: label && label !== name ? name : '',
        after: said?.after ?? '',
        link:
          name === change.name && change.type !== 'charged_rows' ? page : null,
        details:
          details.length > DETAILS
            ? [
                ...details.slice(0, DETAILS - 1),
                `${details.length - DETAILS + 1} more`,
              ]
            : details,
        opens:
          press.entries.some(({ changes }) => changes.length) ||
          (change.action !== 'deleted' && concernsKeys(change)),
        canUndo,
        ifUndone: canUndo
          ? undoes(false)
          : press.undone
            ? ''
            : // The link says it, with the way.
              atPage && instead === 'Not from here'
              ? ''
              : instead,
        undoesAll: canUndo ? undoes(true) : '',
        atPage,
        page,
        undone: undoneWords(press, me, this.several),
        when: shortTime(press.at, now),
      };
    });
    const { since, beforeSince } = this.page;
    const oldest = this.lines.find(({ press }) => press.id < 0);
    if (oldest) {
      oldest.before = `${since ? `Before ${inText(since, now)}, from` : 'From'} other records${
        older?.more ? ', there are more' : ''
      }. ${beforeWords(beforeSince)}`;
    }
    const { since: asked } = this.filter;
    const cut = !!since && (!asked || since > asked);
    const from =
      since && asked ? (since > asked ? since : asked) : (since ?? null);
    this.older = this.page.before !== null;
    this.counted.emit({
      n: this.lines.length,
      more: this.older,
    });
    const none = this.leftOut ? 'No matching changes' : 'No changes';
    this.none = this.older
      ? 'None among the changes read so far'
      : from
        ? `${none} since ${inText(from, now)}${
            cut
              ? ', when recording began. What was changed before is not known.'
              : ''
          }`
        : this.leftOut
          ? none
          : 'No changes recorded yet';
    this.note =
      // Where older ones follow, it stands above them.
      this.lines.length && cut && !oldest
        ? `Recorded since ${inText(since, now)}. Before that: ${lowerFirst(beforeWords(beforeSince))}`
        : '';
    this.cdr.markForCheck();
  }

  trackLine = (_: number, line: Line): number => line.press.id;
  /** All lines, or two and how many more, where the rest is one press away. */
  shownOf = ({ details, opens }: Line): number =>
    opens && details.length > 3 ? 2 : details.length;

  trackIndex = (i: number): number => i;
}

/** What can still be said of the time before the log. */
function beforeWords(known: Page<Press>['beforeSince']): string {
  if (known?.some(action => action !== 'created')) {
    return 'Some edits and deletions may be missing.';
  }
  return known?.length
    ? 'Only what was created is known, no edits and no deletions.'
    : 'Edits and deletions are not known.';
}

const lowerFirst = (text: string) => text[0].toLowerCase() + text.slice(1);

/** The server looked again when it was asked to. */
function reasonOf(error: unknown, press: Press): string {
  const reason = normalizeError(error).context?.['reason'];
  return typeof reason === 'string'
    ? whyNot({
        ...press,
        undo: { possible: false, reason: reason as never },
      })
    : '';
}

const concernsKeys = ({ type, recordId }: LoggedChange) =>
  ['role', 'api', 'mcp'].includes(type) && recordId !== null;

/** The keys behind a role or an API, as they are now. */
function concerned(change: LoggedChange, callers: Caller[]): string {
  const { type, recordId, name } = change;
  const names = callers
    .filter(({ roleId, rows }) =>
      type === 'role' ? roleId === Number(recordId) : reaches(rows, name)
    )
    .map(caller => caller.name);
  if (type === 'role') {
    return names.length
      ? `Keys with this role now: ${names.join(', ')}`
      : 'No key has this role now';
  }
  return names.length
    ? `Keys that can call it now: ${names.join(', ')}`
    : 'No key can call it now';
}
