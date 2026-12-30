import {
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  OnDestroy,
  OnInit,
  Output,
  ViewChild,
  inject,
} from '@angular/core';
import {
  DOCUMENT,
  DatePipe,
  NgFor,
  NgIf,
  NgTemplateOutlet,
} from '@angular/common';
import { Params, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatSelectModule } from '@angular/material/select';
import { TranslocoPipe } from '@ngneat/transloco';
import { paperOf } from 'src/app/shared/compare/print-paper';
import {
  AuditInputs,
  DfAuditLeadComponent,
} from '../df-audit-lead/df-audit-lead.component';
import { DfDmChangeTextComponent } from 'src/app/adf-data-masking/df-dm-change-text.component';
import { DfEmptyStateComponent } from 'src/app/shared/components/df-empty-state/df-empty-state.component';
import { DfSkeletonComponent } from 'src/app/shared/components/df-skeleton/df-skeleton.component';
import { DfSystemConfigDataService } from 'src/app/shared/services/df-system-config-data.service';
import { PersonalColumn } from 'src/app/adf-data-masking/masking-impact';
import {
  ColumnRef,
  ValuesCaller,
  inRow,
  readersOf,
} from 'src/app/shared/access/real-values';
import {
  HEALTH,
  groupCounts,
  groupOf,
  reasonMissing,
  toCheckAmong,
} from 'src/app/adf-data-masking/column-state';
import { recordedSince, recordedWords } from 'src/app/shared/calls/call-words';
import type { Recorded } from 'src/app/shared/calls/calls.types';
import { readPeriod } from 'src/app/shared/record/read-period';
import { SAMPLE_NAME } from 'src/app/shared/sample/sample-name';
import { ComplianceStore, today } from '../compliance.store';
import { openByHarm, saysLog, stamp, titleOf } from '../compliance-words';
import {
  ClearedColumn,
  ReportReader,
  byKind,
  changesOf,
  clearedByHand,
  clearedBySample,
  groupsOf,
  readerNames,
  strictestFirst,
} from '../report-readers';
import { focusFrom } from '../focus-from';
import { DfOpensToChooseDirective } from '../df-opens-to-choose.directive';
import { ExportFacts, countChecks } from '../compliance-truth';
import { logLink, notKnownOf } from '../log-link';
import {
  BaselineControl,
  BaselineDetail,
  CallerReads,
  ControlStatus,
  ReportReads,
} from '../compliance.types';

const LIGHT: Record<ControlStatus, 'ok' | 'warn' | 'open' | 'idle'> = {
  pass: 'ok',
  fail: 'open',
  inactive: 'warn',
  empty: 'idle',
  manual: 'idle',
  na: 'idle',
};
const READS_WHY = [
  'no_log',
  'before_recording',
  'not_scanned',
  'not_covered',
  'unreadable',
];
const PRINTING = 'cp-printing';

/** Tables named where reads are not known; the others are counted. */
const MOST_TABLES = 5;
const MOST_WAITING = 8;
const number = (count: number) => count.toLocaleString('en-US');
/** The report is read on another day, so "today" says nothing. */
const fixedTime = (at: Date) => stamp(at.toISOString(), true);

/** Reads that came out in one way. */
interface ReadsRow {
  code: 'real' | 'masked' | 'unknown';
  /** Without tests, where these are told apart. */
  apps: string;
  tests: string | null;
  notes: Array<{ text: string; tables?: string }>;
}

/** One line of the first page. */
interface ShortLine {
  id: string;
  text: string;
  /** The calls behind its numbers. */
  links?: Array<{ words: string; params: Params }>;
  /** What the answer does not cover, below it. */
  limits?: string;
}

/** What one caller read of one table. */
interface CallerLine {
  row: CallerReads;
  who: string;
  kind: string;
  reads: Params | null;
  notKnown: Params | null;
}

/**
 * The checks of one baseline on paper: what was looked at, when, by whom,
 * what holds and what is open. It helps with an audit; it is not a result of
 * one, and says so. The browser's print dialog saves it as a PDF.
 */
@Component({
  selector: 'df-compliance-report',
  standalone: true,
  imports: [
    DatePipe,
    NgFor,
    NgIf,
    NgTemplateOutlet,
    MatButtonModule,
    MatSelectModule,
    RouterLink,
    TranslocoPipe,
    DfAuditLeadComponent,
    DfDmChangeTextComponent,
    DfEmptyStateComponent,
    DfSkeletonComponent,
    DfOpensToChooseDirective,
  ],
  templateUrl: './df-compliance-report.component.html',
  styleUrls: ['./df-compliance-report.component.scss'],
})
export class DfComplianceReportComponent implements OnInit, OnDestroy {
  @Input({ required: true }) store!: ComplianceStore;
  @Input() detail?: BaselineDetail;
  @Output() back = new EventEmitter<void>();
  /** Another API, or null for all of them. */
  @Output() service = new EventEmitter<string | null>();

  private document = inject(DOCUMENT);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly version = inject(DfSystemConfigDataService).environment.platform
    ?.version;

  /** The API the report is about, by its label. */
  get about(): string | null {
    const { reportService } = this.store;
    return reportService && this.apiWords(reportService);
  }

  /** Whoever opens the report waits here, and goes on from its heading. */
  @ViewChild('waiting') set waiting(at: ElementRef<HTMLElement> | undefined) {
    if (!at || this.waited) return;
    this.waited = true;
    focusFrom(at.nativeElement);
  }
  private waited = false;

  /** "All APIs", or the one. */
  get scope(): string {
    return this.about ?? this.store.t('report.allApis');
  }

  /** Fixed when the page opens: the report is of one moment. */
  from!: ExportFacts;
  private sheet: HTMLElement | null = null;
  private title = '';
  private wasDark = false;

  ngOnInit(): void {
    this.from = this.store.exportFacts;
    this.store.loadReaders();
  }

  ngOnDestroy(): void {
    this.afterPrint();
  }

  get counts() {
    return countChecks(this.detail?.controls ?? []);
  }

  readonly titleOf = titleOf;
  readonly byKind = byKind;

  kindName(kind: string | null): string {
    const { store } = this;
    return kind === 'government'
      ? store.t('report.kindGovernment')
      : store.className(kind ?? '');
  }

  light(c: BaselineControl): string {
    return LIGHT[c.status];
  }

  finding(c: BaselineControl): string | null {
    if (c.status === 'inactive') return this.store.inactiveWords;
    return c.status === 'empty' ? this.store.t('finding.empty') : c.detail;
  }

  /** Columns that are personal; those to check have a list of their own. */
  get personal(): PersonalColumn[] {
    const { impact } = this.store.reportFacts ?? {};
    return strictestFirst(
      (impact?.columns ?? []).filter(c => groupOf(c) === 'masked')
    );
  }

  /** What it may do with rows, beside what it reads. */
  changesWords(r: ReportReader): string {
    const can = changesOf(this.store.readerChanges, r);
    if (!can) return '';
    const { write, writeTables, delete: gone, deleteTables } = can;
    const say = (key: string, tables: string[], count: number) =>
      count
        ? this.store.t(`report.change.${key}`, {
            tables:
              count > MOST_TABLES
                ? this.store.plural('tables', count)
                : tables.map(name => name.replace(/^[^.]+\./, '')).join(', '),
          })
        : '';
    if (!writeTables && !deleteTables) return this.store.t('report.change.no');
    return [...write].sort().join() === [...gone].sort().join() &&
      writeTables === deleteTables
      ? say('both', write, writeTables)
      : [say('write', write, writeTables), say('delete', gone, deleteTables)]
          .filter(Boolean)
          .join(' ');
  }

  // ----------------------------------------------------- sheet before it

  private leadOf: unknown[] = [];
  private leadKept!: AuditInputs;
  /** What the first sheet takes from the report: the same moment, the same
   *  API. The same object until one of them moves. */
  get lead(): AuditInputs {
    const { store, detail, from } = this;
    const now = [
      store.reportFacts,
      store.reportService,
      store.reads,
      detail,
      from,
    ];
    if (!this.leadKept || now.some((one, i) => one !== this.leadOf[i])) {
      this.leadOf = now;
      const personal = new Map<string, string[]>();
      for (const { service, table } of this.personal) {
        personal.set(service, [...(personal.get(service) ?? []), table]);
      }
      this.leadKept = {
        controls: detail?.controls ?? [],
        personal,
        service: store.reportService ?? null,
        at: from.at,
        since: this.recordFrom,
        unexplained: (store.reportFacts?.all ?? []).filter(reasonMissing),
        health: (store.reportFacts?.impact.columns ?? []).filter(
          c => c.class === HEALTH && groupOf(c) === 'review'
        ),
      };
    }
    return this.leadKept;
  }
  /** From then on every call is written down, the refused ones too. */
  private get recordFrom(): string | null {
    return recordedSince(this.recorded)?.toISOString() ?? null;
  }
  @ViewChild(DfAuditLeadComponent) private first?: DfAuditLeadComponent;
  saveTable(): void {
    this.first?.save(`${this.detail?.name} ${this.scope} ${today()}.csv`);
  }
  /** The name; the address stands in the report. */
  get preparedBy(): string {
    return this.from.preparedBy.replace(/ \(.*\)$/, '');
  }

  passed(d: BaselineDetail): BaselineControl[] {
    return this.byStatus(d, 'pass');
  }

  /** Everything a person still has to do, most harmful first. */
  openItems(d: BaselineDetail): BaselineControl[] {
    return [
      ...openByHarm(d.controls),
      ...this.byStatus(d, 'inactive'),
      ...this.byStatus(d, 'empty'),
    ];
  }

  words(c: BaselineControl): string | null {
    return this.store.plain(c) ?? this.finding(c);
  }

  /** The server's own sentence, where `words` says it differently. */
  exact(c: BaselineControl): string | null {
    return this.store.exact(c);
  }

  asked(c: BaselineControl): string | null {
    return c.status === 'fail' ? this.store.askedLine(c) : null;
  }

  // ----------------------------------------------------------- first page

  /** What a reader has to know who reads only this page. */
  short(d: BaselineDetail): ShortLine[] {
    return [
      { id: 'strict', text: this.strictWords },
      { id: 'checks', text: this.checksWords() },
      { id: 'personal', text: this.personalWords() },
      { id: 'who', text: this.whoWords() },
      {
        id: 'record',
        text: [this.countedWords, this.realWords].filter(Boolean).join(' '),
        links: this.recordLinks,
        limits: this.loggedWords(d),
      },
    ].filter(
      ({ id, text, limits }) =>
        text || limits || (id === 'record' && this.readRows.length)
    );
  }

  /** What has to be known first: the strictest kind of personal data that goes
   *  out as it is, and who gets it. */
  get strictWords(): string {
    const { store } = this;
    const { reportFacts: facts, whoReads: who, values } = store;
    if (!facts?.impact.columns.length || !who || !values) return '';
    const readers = readersOf(values);
    // Who gets which: two who read different columns are two sentences.
    const kinds = byKind(facts.impact.columns).flatMap(({ kind, columns }) => {
      const real = groupsOf(readers, columns);
      return kind && real.length ? [{ kind, real }] : [];
    });
    const [first] = kinds;
    if (!first) {
      // An undecided column may be personal, and goes out all the same.
      return who.unread.length || who.list.some(r => r.waiting.length)
        ? ''
        : store.t('report.short.strictNone');
    }
    const rank = ({ kind }: ValuesCaller) =>
      ['admins', 'agent_as_admin'].indexOf(kind);
    const isOther = (reader: ValuesCaller) => rank(reader) < 0;
    const isLikely = (columns: PersonalColumn[]) =>
      columns.every(column => groupOf(column) === 'review');
    const say = (one: typeof first) =>
      [...one.real]
        // Keys, people and agents before administrators, as everywhere.
        .sort((a, b) => +b.readers.some(isOther) - +a.readers.some(isOther))
        .map(({ columns, readers }) =>
          store.t(`report.short.strict${isLikely(columns) ? 'Likely' : ''}`, {
            kind: this.kindName(one.kind),
            columns: this.names(columns),
            names: inRow([
              ...new Set(
                [...readers]
                  .sort((a, b) => rank(a) - rank(b))
                  .map(({ name }) => name)
              ),
            ]),
          })
        )
        .join(' ');
    // Admins read almost everything; what others get is the next question.
    const others = ({ real }: typeof first) =>
      real.some(({ readers }) => readers.some(isOther));
    const next = others(first) ? undefined : kinds.find(others);
    // Health data is said, however strict what stands before it.
    const health = kinds.find(({ kind }) => kind === HEALTH);
    return [...new Set([first, next, health])]
      .flatMap(one => (one ? [say(one)] : []))
      .join(' ');
  }

  private checksWords(): string {
    const n = this.counts;
    const rest = (['fail', 'inactive', 'empty', 'manual'] as const)
      .filter(k => n[k])
      .map(k => this.store.t(`rest.${k}`, { count: n[k] }));
    return [
      this.store.t('report.short.checks', {
        pass: n.pass,
        checked: n.checked,
      }),
      rest.length ? `${rest.join(', ')}.` : '',
    ]
      .filter(Boolean)
      .join(' ');
  }

  /** "3 databases scanned, 1 of them without columns. 67 columns: 5 personal,
   *  31 to check, 31 with nothing found." Every number of the report is one of
   *  these. */
  private personalWords(): string {
    const { store } = this;
    const { reportFacts: facts, reportService } = store;
    if (!facts) return store.t('report.unread');
    const { scanned } = facts.impact;
    if (!scanned) return store.t('report.nothingScanned');
    const all = facts.services.filter(
      ({ service }) => !reportService || service === reportService
    ).length;
    const held = new Set(facts.all.map(({ service }) => service)).size;
    const { now, later } = toCheckAmong(facts.all, facts.values);
    const counts = {
      ...groupCounts(facts.all),
      review: now.length,
      later: later.length,
    };
    return [
      store.t(`report.short.databases${all > held ? 'Empty' : ''}`, {
        databases: store.plural('databases', Math.max(all, held)),
        empty: all - held,
      }),
      store.t('report.short.groups', {
        columns: store.plural('columns', scanned),
        groups: (['masked', 'review', 'later', 'clear', 'none'] as const)
          .filter(group => counts[group])
          .map(group =>
            store.t(`report.short.group.${group}`, { count: counts[group] })
          )
          .join(', '),
      }),
    ].join(' ');
  }

  /** Who gets real values, as the server says it. */
  get valuesWords(): string {
    return (
      this.store.whoGets(this.store.reportService) ??
      this.store.t('report.values.unknown')
    );
  }

  private whoWords(): string {
    const { store } = this;
    if (!store.reportFacts?.impact.columns.length) return '';
    const who = store.whoReads;
    if (!who) return store.t('report.readersUnread');
    // Being let in and seeing the value are two things.
    const covered = who.list.filter(r =>
      ['masked', 'check', 'undecided'].includes(r.sight)
    );
    const masked = covered.filter(r => !r.waiting.length);
    const undecided = covered.filter(r => r.waiting.length);
    const open = who.list.filter(r => !covered.includes(r));
    const groups = (['key', 'agent', 'person', 'admin'] as const)
      .map(kind => ({
        kind,
        names: this.namesFor(open.filter(r => r.kind === kind)),
      }))
      .filter(g => g.names.length)
      .map(
        g => `${store.t(`report.short.kind.${g.kind}`)}: ${inRow(g.names)}.`
      );
    return [
      groups.length
        ? [
            open.every(r => ['clear', 'partly'].includes(r.sight))
              ? store.t('report.short.withReal')
              : '',
            ...groups,
          ]
            .filter(Boolean)
            .join(' ')
        : who.unread.length
          ? ''
          : undecided.length
            ? ''
            : store.t(
                masked.length ? 'report.short.nobodyReal' : 'report.nobody'
              ),
      masked.length
        ? store.t('report.short.getsMasked', {
            names: inRow(readerNames(masked)),
          })
        : '',
      undecided.length
        ? store.t('report.short.getsUndecided', {
            names: inRow(readerNames(undecided)),
          })
        : '',
      ...this.unreadWords,
    ]
      .filter(Boolean)
      .join(' ');
  }

  /** Names of readers, with what they do not get or get alone as stored. */
  private namesFor(readers: ReportReader[]): string[] {
    return readers.flatMap(r => {
      const names = readerNames([r]);
      return r.apart
        ? [
            this.store.t(`report.short.apart.${r.apart.gets}`, {
              name: inRow(names),
              columns: this.names(r.apart.columns),
            }),
          ]
        : names;
    });
  }

  /** The people behind a key or an agent. */
  people(r: ReportReader): string {
    if (r.kind === 'person') return this.personWords(r) ?? r.name;
    if (r.people.length) return inRow(r.people);
    return r.createdBy
      ? this.store.t('report.createdBy', { name: r.createdBy })
      : this.store.t('report.unknown');
  }

  /** "With the key Claims dashboard. Has never signed in." */
  private personWords({ id }: ReportReader): string | null {
    const [user, role] = id.replace('person:', '').split(':').map(Number);
    const reach = this.store.reach.get(user);
    if (!reach) return null;
    const keys = reach.keys
      .filter(({ works, roleId }) => works && roleId === role)
      .map(({ name }) => name);
    const key = keys.length ? (keys.length > 1 ? 'keys' : 'key') : 'none';
    return [
      this.store.t(`report.person.${key}`, { names: inRow(keys) }),
      reach.lastSignIn
        ? this.store.t('report.person.signedIn', {
            when: stamp(reach.lastSignIn, true),
          })
        : this.store.t('report.person.never'),
    ].join(' ');
  }

  kindWords(r: ReportReader): string {
    const kind = this.store.t(`report.kind.${r.kind}`);
    return r.role
      ? this.store.t('report.withRole', { kind, role: r.role })
      : kind;
  }

  /** By name, or how many of the columns to check, which the report lists. */
  waitingWords({ waiting }: ReportReader): string {
    return waiting.length > MOST_WAITING
      ? this.store.plural('columns', waiting.length)
      : this.names(waiting);
  }

  names(columns: ColumnRef[]): string {
    return columns
      .map(
        c =>
          `${this.sameTables.has(c.table) ? `${c.service}.` : ''}${c.table}.${c.column}`
      )
      .join(', ');
  }

  private twins?: { of: unknown; tables: Set<string> };

  /** Tables of one name in several APIs, which have to be told apart. */
  private get sameTables(): Set<string> {
    const facts = this.store.reportFacts;
    if (this.twins?.of !== facts || !this.twins) {
      const apis = new Map<string, string>();
      const tables = new Set<string>();
      for (const { service, table } of facts?.impact.columns ?? []) {
        if ((apis.get(table) ?? service) !== service) tables.add(table);
        apis.set(table, service);
      }
      this.twins = { of: facts, tables };
    }
    return this.twins.tables;
  }

  /** Groups of readers nobody could look up: the list is not complete. */
  get unreadWords(): string[] {
    return (this.store.whoReads?.unread ?? []).map(kind =>
      this.store.t(`report.unreadKind.${kind}`)
    );
  }

  readonly states = ['review', 'none'] as const;

  /** Who got real values, first: "Real values went to Dora Hale. No app or AI
   *  has read personal data." */
  private answer({ byCaller = [], byCallerMore }: ReportReads): string[] {
    const { store } = this;
    if (byCallerMore || !byCaller.length) return [];
    const real = this.callerLines.filter(({ row }) => row.real);
    const known = real.filter(({ row }) => row.name || row.kind === 'nobody');
    // Numbers say nothing about whoever is gone.
    const gone = real.length - known.length;
    const goneWords = gone
      ? [store.t(`report.record.gone${gone === 1 ? 'One' : 'Many'}`, { gone })]
      : [];
    return [
      ...(real.length
        ? [
            store.t('report.record.realTo', {
              names: inRow([
                ...new Set(known.map(({ who }) => who)),
                ...goneWords,
              ]),
            }),
          ]
        : []),
      ...(byCaller.every(({ kind }) => kind === 'admin' || kind === 'person')
        ? [store.t('report.record.noApp')]
        : []),
    ];
  }

  /** "16 calls since Dec 26, 2026, 01:22. With real values: 16, masked: 0.
   *  94 earlier calls: columns not known." */
  private get countedWords(): string {
    const { store } = this;
    const { reads } = store;
    const counted = reads?.counted;
    if (!reads || !counted) return '';
    const { real, masked, notKnown } = counted;
    const fields = reads.starts?.fields ?? reads.since;
    if (!counted.reads && !notKnown) return this.onlyHere(reads);
    const rows = reads.byCaller ?? [];
    const byAdmins =
      !reads.byCallerMore &&
      rows.every(row => row.kind === 'admin' || !row.notKnown);
    const said = readPeriod(
      {
        reads: counted.reads,
        notKnown,
        earlier: reads.reasons.every(
          ({ reason }) => reason === 'before_recording'
        ),
        byAdmins: byAdmins && rows.length > 0,
        since: fields ? new Date(fields) : null,
        days: reads.days,
      },
      fixedTime
    );
    return [
      ...this.answer(reads),
      store.t('report.record.personal', { said: store.said(said.known) }),
      counted.reads
        ? store.t('report.record.how', {
            real: number(real),
            masked: number(masked),
          })
        : '',
      real + masked > counted.reads ? store.t('report.record.both') : '',
      store.said(said.notKnown),
    ]
      .filter(Boolean)
      .join(' ');
  }

  /** Nobody outside read anything. What was read on these pages is still a
   *  read, so "none" is said only when there is not even that. */
  private onlyHere({ real, masked, notKnown, days }: ReportReads): string {
    const { store } = this;
    const period = this.period(days);
    if (!real && !masked && !notKnown) {
      return store.t('report.record.none', { period });
    }
    return [
      store.t('report.record.nobodyOutside', { period }),
      real || masked
        ? store.t('report.record.here', {
            real: number(real),
            masked: number(masked),
          })
        : '',
      notKnown
        ? store.t('report.record.hereNotKnown', {
            count: number(notKnown),
            tables: this.tablesNotKnown(),
          })
        : '',
    ]
      .filter(Boolean)
      .join(' ');
  }

  private tablesNotKnown(): string {
    const by = [...(this.store.reads?.notKnownBy ?? [])].sort(
      (a, b) => b.count - a.count
    );
    const names = by
      .slice(0, MOST_TABLES)
      .map(b => `${b.service}.${b.table} ${number(b.count)}`)
      .join(', ');
    return names && ` (${names}${by.length > MOST_TABLES ? ', …' : ''})`;
  }

  private linksOf?: { reads: ReportReads; links: ShortLine['links'] };

  private get recordLinks(): ShortLine['links'] {
    const { reads } = this.store;
    const counted = reads?.counted;
    if (!reads || !counted?.filter) return undefined;
    if (this.linksOf?.reads !== reads) {
      const link = (key: string, count: number, params: Params) =>
        count
          ? [
              {
                words: this.store.t(`report.record.${key}`, {
                  count: number(count),
                }),
                params,
              },
            ]
          : [];
      this.linksOf = {
        reads,
        links: [
          ...link('look', counted.reads, logLink(counted.filter)),
          ...link(
            'lookNotKnown',
            counted.notKnown,
            logLink(notKnownOf(counted.filter))
          ),
        ],
      };
    }
    return this.linksOf.links;
  }

  private callersOf?: { reads: ReportReads; lines: CallerLine[] };

  /** Who read what, how often and when last. */
  get callerLines(): CallerLine[] {
    const { reads } = this.store;
    if (!reads?.byCaller) return [];
    if (this.callersOf?.reads !== reads) {
      this.callersOf = {
        reads,
        lines: reads.byCaller.map(row => ({
          row,
          who:
            row.name ??
            this.store.t(
              row.kind === 'nobody'
                ? 'report.record.nobody'
                : 'report.record.goneCaller',
              { id: row.id }
            ),
          kind: this.store.t(`report.record.kind.${row.kind}`),
          reads: row.filter && row.reads ? logLink(row.filter) : null,
          notKnown:
            row.notKnownFilter && row.notKnown
              ? logLink(row.notKnownFilter)
              : null,
        })),
      };
    }
    return this.callersOf.lines;
  }

  /** From when on each kind of record exists, as everywhere. */
  get startsWords(): string {
    return recordedWords(this.recorded, date =>
      stamp(date.toISOString(), true)
    );
  }
  private get recorded(): Recorded {
    const { calls, refused, fields } = this.store.reads?.starts ?? {};
    const at = (text?: string | null) => (text ? new Date(text) : null);
    return {
      since: at(calls),
      refusedSince: at(refused),
      fieldsSince: at(fields),
    };
  }

  readonly number = number;

  private readsOf?: { reads: ReportReads; rows: ReadsRow[] };

  /** How often personal data went out, and for which reads that is not known:
   *  the numbers of the server's own report. */
  get readRows(): ReadsRow[] {
    const { reads } = this.store;
    // Newer servers count them caller by caller.
    if (!reads || reads.counted) return [];
    if (this.readsOf?.reads !== reads) {
      this.readsOf = { reads, rows: this.rowsOf(reads) };
    }
    return this.readsOf.rows;
  }

  private rowsOf(reads: ReportReads): ReadsRow[] {
    const { byAdmins, tests, notKnown, notKnownTests, since } = reads;
    const t = (key: string, params?: Record<string, unknown>) =>
      this.store.t(`report.reads.${key}`, params);
    const why = (reason: string) =>
      t(`why.${READS_WHY.includes(reason) ? reason : 'other'}`, {
        when: since ? stamp(since, true) : '',
      });
    const row = (code: ReadsRow['code'], all: number, own: number | null) => ({
      code,
      apps: number(all - (own ?? 0)),
      tests: own === null ? null : number(own),
      notes: [] as ReadsRow['notes'],
    });
    const real = row('real', reads.real, tests?.real ?? null);
    if (byAdmins) {
      const key = tests?.real ? 'byAdminsAll' : 'byAdmins';
      real.notes.push({
        text: t(key, { count: number(byAdmins), of: number(reads.real) }),
      });
    }
    const open = row('unknown', notKnown, notKnownTests);
    open.notes = !notKnown
      ? []
      : reads.reasons.map(({ reason, count }) => ({
          text:
            reads.reasons.length > 1
              ? `${number(count)}: ${why(reason)}`
              : why(reason),
          tables: this.tablesOf(reads, reason, count),
        }));
    return [real, row('masked', reads.masked, tests?.masked ?? null), open];
  }

  /** "claims.members 76, claims.claims 41 and 3 in other tables" */
  private tablesOf(reads: ReportReads, reason: string, all: number): string {
    const by = reads.notKnownBy
      .filter(b => b.reason === reason)
      .sort((a, b) => b.count - a.count)
      .slice(0, MOST_TABLES);
    if (!by.length) return '';
    const names = by
      .map(b => `${b.service}.${b.table} ${number(b.count)}`)
      .join(', ');
    const rest = all - by.reduce((n, { count }) => n + count, 0);
    return rest > 0
      ? this.store.t('report.reads.elsewhere', { names, count: number(rest) })
      : names;
  }

  /** What the table counts, and from when on. */
  get readsPeriod(): string {
    return this.store.reads ? this.period(this.store.reads.days) : '';
  }

  /** "In the last 30 days", or since when there is a record at all. */
  private period(days: number): string {
    const since = this.store.requestLog?.since;
    return since && since.getTime() > Date.now() - days * 86_400_000
      ? this.store.t('report.reads.since', {
          when: stamp(since.toISOString(), true),
        })
      : this.store.t('report.reads.days', { days });
  }

  /** How often personal data went out as it is, by the same log. */
  private get realWords(): string {
    // They have a table of their own.
    if (this.store.reads) return '';
    const real = this.store.requestLog?.real;
    if (!real) return '';
    const { count, atLeast } = real;
    return this.store.t(
      `report.short.${!count ? 'realCallsNone' : count === 1 ? 'realCall' : 'realCalls'}`,
      {
        count: `${count.toLocaleString('en-US')}${atLeast ? '+' : ''}`,
        period: this.period(30),
      }
    );
  }

  /** Whether the calls are written down at all. */
  private loggedWords(d: BaselineDetail): string {
    const c = d.controls.find(x => x.id === 'platform.audit');
    const log = this.store.logWords;
    if (!c || c.status === 'na') return log ?? '';
    if (saysLog(c)) return (this.store.plain(c) && log) || (c.detail ?? '');
    if (c.status === 'fail') {
      // The list below says what that means.
      return (
        log ??
        (this.store.plain(c)
          ? this.store.t('report.short.unlogged')
          : (c.detail ?? ''))
      );
    }
    return [c.detail, log].filter(Boolean).join(' ');
  }

  /** What a passing check leaves out, where its own sentence does not say it. */
  noteBeside(c: BaselineControl): string | null {
    const note = c.status === 'pass' ? this.store.passNote(c) : null;
    return note === c.detail ? null : note;
  }

  byStatus(d: BaselineDetail, ...states: ControlStatus[]): BaselineControl[] {
    return d.controls.filter(c => states.includes(c.status));
  }

  /** What a call for this column returns today, and to whom. */
  returnedAs({ service, table, column, format }: PersonalColumn): string {
    const { values } = this.store;
    if (!values) return this.store.t('report.unknown');
    const gets = readersOf(values).flatMap(({ name, reads }) =>
      reads
        .filter(r => r.service === service && r.table === table)
        .flatMap(r => r.columns)
        .filter(c => c.name === column)
        .map(c => ({ name, real: c.gets === 'real' }))
    );
    const real = [...new Set(gets.filter(g => g.real).map(g => g.name))];
    // For somebody who has never seen the masking page.
    const masked = this.store.t(`report.format.${format ?? 'redact'}`);
    if (!real.length) return masked[0].toUpperCase() + masked.slice(1);
    return real.length === new Set(gets.map(g => g.name)).size
      ? this.store.t('report.real')
      : this.store.t('report.realFor', { names: inRow(real), masked });
  }

  /** Everybody by name; people who read this decide about people. */
  readers(c: PersonalColumn): string {
    const who = this.store.whoReads;
    if (!who) return this.store.t('report.unknown');
    const names = readerNames(
      who.list.filter(r => r.columns.some(x => x.id === c.id))
    );
    if (names.length) return inRow(names);
    return this.store.t(who.unread.length ? 'report.unknown' : 'report.noOne');
  }

  /** Null: could not be read, which is not the same as none. */
  get cleared(): ClearedColumn[] | null {
    const { reportFacts: facts } = this.store;
    return facts && clearedByHand(facts.all);
  }

  /** Columns that came marked not personal with made-up records. */
  get clearedWithSample(): number {
    return clearedBySample(this.store.reportFacts?.all ?? []);
  }

  /** "Sample claims, made-up data" */
  apiWords(service: string): string {
    const label = this.labelOf(service);
    return service.startsWith(SAMPLE_NAME)
      ? this.store.t('report.sample', { label })
      : label;
  }

  private labelOf(service: string): string {
    const known = this.store.reportFacts?.services.find(
      s => s.service === service
    );
    return known?.label || service;
  }

  when(iso: string | null): string {
    return (iso && stamp(iso, true)) || this.store.t('report.notRecorded');
  }

  /** Tables with the columns to check, or with those nothing was found in. */
  undecided(
    state: 'review' | 'none'
  ): Array<{ table: string; columns: string }> {
    const out = new Map<string, string[]>();
    for (const c of this.store.reportFacts?.all ?? []) {
      // What somebody marked without a reason is told above, with the name.
      if (groupOf(c) !== state || reasonMissing(c)) continue;
      const table = `${c.service}.${c.table}`;
      out.set(table, [...(out.get(table) ?? []), c.column]);
    }
    return [...out].map(([table, columns]) => ({
      table,
      columns: columns.join(', '),
    }));
  }

  /** The page stays while a missing part is read again. */
  private opened: { service: string | null; id?: string } | null = null;

  get ready(): boolean {
    const { store, opened } = this;
    if (!store.reportRead) {
      return (
        opened?.service === store.reportService && opened.id === this.detail?.id
      );
    }
    if (this.detail && !opened) this.from = store.exportFacts;
    this.opened = { service: store.reportService, id: this.detail?.id };
    return true;
  }

  get missing(): string {
    return this.store.partNames(this.store.reportMissing);
  }

  get finished(): boolean {
    return this.store.reportRead && !this.store.reportMissing.length;
  }

  again(): void {
    this.store.readMissing();
  }

  print(): void {
    if (this.finished) window.print();
  }

  /**
   * The app scrolls inside its own frame, which would cut the paper after one
   * page: print a copy that hangs directly under the body, in light colors.
   */
  @HostListener('window:beforeprint')
  beforePrint(): void {
    const page = this.host.nativeElement.querySelector<HTMLElement>('.page');
    if (!page || this.sheet) return;
    const { body } = this.document;
    this.sheet = this.document.createElement('div');
    this.sheet.className = 'cp-sheet';
    this.sheet.appendChild(paperOf(page));
    body.appendChild(this.sheet);
    this.wasDark = body.classList.contains('dark-theme');
    body.classList.remove('dark-theme');
    body.classList.add(PRINTING);
    // The name the browser gives the PDF.
    this.title = this.document.title;
    this.document.title = `${this.detail?.name} ${this.scope} ${this.from.instance} ${today()}`;
  }

  @HostListener('window:afterprint')
  afterPrint(): void {
    if (!this.sheet) return;
    this.sheet.remove();
    this.sheet = null;
    const { body } = this.document;
    body.classList.remove(PRINTING);
    if (this.wasDark) body.classList.add('dark-theme');
    this.document.title = this.title;
  }

  trackControl = (_: number, c: BaselineControl) => c.id;
  /** Where a long name may go on in the next line. */
  pieces = (name: string): string[] => name.split(/(?<=[._])/);

  trackChange = (_: number, e: { id: number }) => e.id;
  trackColumn = (_: number, c: PersonalColumn) => c.id;
  trackReader = (_: number, r: ReportReader) => r.id;
  trackCleared = (_: number, c: ClearedColumn) => c.id;
  trackRow = (_: number, r: ReadsRow) => r.code;
  trackCaller = (_: number, { row }: CallerLine) =>
    `${row.kind}:${row.id}:${!!row.deleted}:${row.service}.${row.table}`;
  trackLine = (_: number, l: ShortLine) => l.id;
}
