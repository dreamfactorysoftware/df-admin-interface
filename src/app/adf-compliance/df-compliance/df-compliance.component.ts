import { DF_DIALOG } from 'src/app/shared/constants/dialog';
import {
  Component,
  ElementRef,
  Injector,
  OnDestroy,
  OnInit,
  ViewChild,
  inject,
} from '@angular/core';
import { NgClass, NgFor, NgIf, NgTemplateOutlet } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { TranslocoPipe } from '@ngneat/transloco';
import { Subscription, firstValueFrom } from 'rxjs';
import { DfValuesDialog } from 'src/app/shared/access/df-values-dialog';
import type { ValuesDialogData } from 'src/app/shared/access/df-values-dialog.component';
import { DfEmptyStateComponent } from 'src/app/shared/components/df-empty-state/df-empty-state.component';
import { DfPaywallComponent } from 'src/app/shared/components/df-paywall/df-paywall.component';
import { DfSkeletonComponent } from 'src/app/shared/components/df-skeleton/df-skeleton.component';
import { DfRehearsalSinceComponent } from 'src/app/shared/rehearsal/df-rehearsal-since.component';
import { DfDmStatusComponent } from 'src/app/adf-data-masking/df-dm-status/df-dm-status.component';
import { StatusNext } from 'src/app/adf-data-masking/df-dm-status/dm-status';
import { PersonalColumn } from 'src/app/adf-data-masking/masking-impact';
import { SAMPLE_NAME } from 'src/app/shared/sample/sample-name';
import { rankTables } from 'src/app/shared/compare/tables';
import type { CompareSheetData } from 'src/app/shared/compare/df-compare-sheet.component';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { ROUTES } from 'src/app/shared/types/routes';
import { dialogOpener } from 'src/app/shared/utilities/dialog-opener';
import {
  ADMIN_CHECKS,
  OWN_FIX,
  checkFix,
  columnsOf,
  countLater,
  firstQuestion,
  isOnServer,
} from '../check-fix';
import { CheckCounts, countChecks } from '../compliance-truth';
import {
  LEVELS,
  levelOf,
  openByHarm,
  saysLog,
  titleOf,
} from '../compliance-words';
import { ComplianceStore, fixLink } from '../compliance.store';
import { strictestFirst } from '../report-readers';
import {
  BaselineChange,
  BaselineControl,
  BaselineDetail,
  BaselineSummary,
  ControlStatus,
  ReportFormat,
} from '../compliance.types';
import {
  ApplyAnswer,
  ApplyDialogData,
  DfComplianceApplyDialogComponent,
} from './df-compliance-apply-dialog.component';
import {
  DfComplianceReadersDialogComponent,
  ReadersDialogData,
} from './df-compliance-readers-dialog.component';
import { fixAfter } from '../fix-after';
import { hasReaders } from '../finding-readers';
import { DfOpensToChooseDirective } from '../df-opens-to-choose.directive';
import type { ValuesRequest } from 'src/app/shared/access/real-values';
import { rulesDoor } from 'src/app/shared/shell/doors';
import {
  DfComplianceFixDialogComponent,
  FixDialogData,
} from './df-compliance-fix-dialog.component';
import {
  AskDialogData,
  DfComplianceAskDialogComponent,
} from './df-compliance-ask-dialog.component';
import { DfComplianceReportComponent } from '../df-compliance-report/df-compliance-report.component';
import { shortWhen } from 'src/app/adf-data-masking/dm-time';
import { stateLink } from 'src/app/shared/access/values-state';

/** Who gets what is decided on the page Data masking. */
const MODE_CHECK = 'masking.mode';

/** One action for a check. */
export type CheckAction =
  | {
      kind: 'link';
      path: string;
      query: Record<string, string | string[]>;
      /** Nothing is wrong there: a list to look through. */
      look?: boolean;
    }
  /** Changes this one setting. */
  | { kind: 'fix' }
  /** Only the server can change it: ready text for whoever runs it. */
  | { kind: 'ask' };

/** A manual, n/a or empty check has no state of its own to show. */
const STATUS_LIGHT: Record<ControlStatus, 'ok' | 'warn' | 'open' | 'idle'> = {
  pass: 'ok',
  fail: 'open',
  inactive: 'warn',
  empty: 'idle',
  manual: 'idle',
  na: 'idle',
};
const matters = ({ matches, new: found }: BaselineChange): boolean =>
  matches !== 0 || !!found;
const isSample = (service: string) => service.startsWith(SAMPLE_NAME);
/** Tables without a record that are passed over. */
const MOST_TRIED = 4;
const MASKING_PAGE = '/api-security/data-masking';

/** Checks of one state under one heading, the open ones by their level. */
interface CheckGroup {
  id: string;
  heading: string;
  checks: BaselineControl[];
}

/**
 * Compliance (/api-security/compliance): baselines grouped by vertical in
 * a rail, the selected one's score, its checks (status, title, framework
 * refs, one action) and Apply / Export / Stop tracking. Manual checks sit
 * collapsed at the end. The selection lives in ?baseline= so links from
 * Data Masking's first run (and reloads) land on it.
 */

@Component({
  selector: 'df-compliance',
  standalone: true,
  imports: [
    NgIf,
    NgFor,
    NgClass,
    NgTemplateOutlet,
    RouterLink,
    MatButtonModule,
    MatDialogModule,
    MatMenuModule,
    MatProgressBarModule,
    MatSelectModule,
    TranslocoPipe,
    DfEmptyStateComponent,
    DfPaywallComponent,
    DfSkeletonComponent,
    DfDmStatusComponent,
    DfRehearsalSinceComponent,
    DfComplianceReportComponent,
    DfOpensToChooseDirective,
  ],
  providers: [ComplianceStore],
  templateUrl: './df-compliance.component.html',
  styleUrls: ['./df-compliance.component.scss'],
})
export class DfComplianceComponent implements OnInit, OnDestroy {
  readonly store = inject(ComplianceStore);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private dialog = inject(MatDialog);
  private injector = inject(Injector);

  /** No security_baseline resource: the shared paywall instead. */
  paywall = false;
  /** Manual checks start collapsed; reset when the baseline changes. */
  manualOpen = false;
  /** Checks whose exact setting is shown. */
  private exact = new Set<string>();
  /** ?report=1: the printable page in place of the checks. */
  report = false;
  private subs: Subscription[] = [];
  /** ?at=open: whoever came for what is open starts there, once. */
  private toOpen = this.route.snapshot.queryParamMap.get('at') === 'open';

  /** The heading of the first group, which is the highest open one. */
  @ViewChild('groupHead')
  set groupHead(head: ElementRef<HTMLElement> | undefined) {
    if (!head || !this.toOpen) return;
    this.toOpen = false;
    setTimeout(() => {
      head.nativeElement.focus({ preventScroll: true });
      head.nativeElement.scrollIntoView?.({ block: 'start' });
    });
  }

  ngOnInit(): void {
    this.subs.push(
      this.route.data.subscribe(d => {
        this.paywall = d?.['data'] === 'paywall';
        if (!this.paywall && !this.store.baselines) {
          this.store.load(
            this.route.snapshot.queryParamMap.get('baseline') ?? undefined
          );
          this.store.loadFacts();
          this.store.loadRecords();
        }
      }),
      this.route.queryParamMap.subscribe(q => {
        // Back to an address without one is back to the first one shown.
        const id = q.get('baseline') ?? this.firstShown;
        this.report = q.get('report') === '1';
        this.store.setReportService(this.report ? q.get('api') : null);
        if (id && id !== this.store.selectedId && this.store.baselines) {
          this.manualOpen = false;
          this.store.select(id);
        }
      })
    );
  }

  private gone = false;

  ngOnDestroy(): void {
    this.gone = true;
    this.subs.forEach(s => s.unsubscribe());
  }

  private firstShown: string | null = null;

  select(id: string): void {
    if (id === this.store.selectedId) return;
    if (!this.route.snapshot.queryParamMap.has('baseline')) {
      this.firstShown = this.store.selectedId;
    }
    this.manualOpen = false;
    this.store.open(id);
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { baseline: id },
      queryParamsHandling: 'merge',
    });
  }

  // -------------------------------------------------------------- derived

  verticalLabel(v: string): string {
    const key = `compliance.verticals.${v}`;
    const label = this.store.t(`verticals.${v}`);
    return label === key ? v : label;
  }

  /** Blank until the checks that hold are known. */
  railScore(b: BaselineSummary): string {
    const n = this.store.countsOf(b);
    return n ? `${n.pass}/${n.checked}` : '';
  }

  railLabel(b: BaselineSummary): string {
    const n = this.store.countsOf(b);
    return [
      b.name,
      b.chosen ? this.store.t('chosen') : '',
      b.adopted ? this.store.t('tracking') : '',
      n ? this.store.t('scoreLabel', { pass: n.pass, total: n.checked }) : '',
    ]
      .filter(Boolean)
      .join(', ');
  }

  private grouped?: { of: unknown[]; groups: CheckGroup[] };

  /** What is open comes first; the rest by how far it is. */
  groups(d: BaselineDetail): CheckGroup[] {
    const of = [d, this.store.maskingMode];
    if (this.grouped?.of.every((part, i) => part === of[i]))
      return this.grouped.groups;
    const open = openByHarm(d.controls);
    const groups = [
      ...LEVELS.map(level => {
        const checks = open.filter(c => levelOf(c) === level);
        return {
          id: `fail-${level}`,
          heading: this.store.t(`groups.open.${level}`, {
            count: checks.length,
          }),
          checks,
        };
      }),
      ...(['inactive', 'empty', 'pass', 'na'] as const).map(state => ({
        id: state,
        heading:
          state === 'inactive'
            ? this.store.inactiveWords
            : this.store.t(`groups.${state}`),
        checks: d.controls.filter(c => c.status === state),
      })),
    ].filter(g => g.checks.length);
    this.grouped = { of, groups };
    return groups;
  }

  manual(d: BaselineDetail): BaselineControl[] {
    return d.controls.filter(c => c.status === 'manual');
  }

  score(d: BaselineDetail): CheckCounts & { pct: number } {
    const n = countChecks(d.controls);
    return { ...n, pct: n.checked ? (n.pass / n.checked) * 100 : 0 };
  }

  /** "5 open, 5 not in force": why the score is what it is. */
  rest(n: CheckCounts): string {
    return (['fail', 'inactive', 'empty'] as const)
      .filter(k => n[k])
      .map(k => this.store.t(`rest.${k}`, { count: n[k] }))
      .join(' · ');
  }

  /**
   * One sentence under the title of an open check: what it means. Passing
   * checks only say what they do not cover; the others stand under a heading
   * that says it for all of them.
   */
  finding(c: BaselineControl): string | null {
    // Since when the log has calls, and what it leaves out.
    if (c.status === 'pass')
      return saysLog(c) ? c.detail : this.store.passNote(c);
    if (c.status === 'inactive' || c.status === 'empty') return null;
    return this.store.plain(c) ?? c.detail;
  }

  /** The server's own sentence, where the page says it in other words. */
  exactSetting(c: BaselineControl): string | null {
    return this.store.exact(c);
  }

  readonly titleOf = titleOf;
  isExact = (c: BaselineControl): boolean => this.exact.has(c.id);

  toggleExact(c: BaselineControl): void {
    if (!this.exact.delete(c.id)) this.exact.add(c.id);
  }

  /** "Asked Tom Olsen Dec 25, 20:41 (Dora Hale)" */
  asked(c: BaselineControl): string | null {
    return c.status === 'fail' ? this.store.askedLine(c) : null;
  }

  /** The button beside it says it where an admin can put it right here. */
  tellsWho(c: BaselineControl): boolean {
    const kind = this.action(c)?.kind;
    return this.store.actor(c) !== 'admin' || !kind || kind === 'ask';
  }

  statusLight(c: BaselineControl): 'ok' | 'warn' | 'open' | 'idle' {
    return STATUS_LIGHT[c.status] ?? 'idle';
  }

  statusLabel(c: BaselineControl): string {
    return this.store.t(`status.${c.status}`);
  }

  /** The baseline's name as a title: "{{name}} baseline", never a score. */
  title(d: BaselineDetail): string {
    return this.store.t('title', { name: d.name });
  }

  /** What it maps to, and that it is not a certification: one muted line. */
  mapped(d: BaselineDetail): string {
    const note = this.store.t('notCertification');
    return d.frameworks?.length
      ? `${this.store.t('mapped', { frameworks: d.frameworks.join(', ') })} · ${note}`
      : note;
  }

  /**
   * An open check's one action, or null. It changes only what this line is
   * about; Apply at the top is for all of them together.
   */
  action(c: BaselineControl): CheckAction | null {
    if (c.status === 'pass' && this.store.passNote(c)) {
      if (c.id === MODE_CHECK) {
        return { kind: 'link', path: MASKING_PAGE, query: {}, look: true };
      }
      const filter = c.id === 'masking.classes' ? 'clear' : 'unchecked';
      return {
        kind: 'link',
        path: MASKING_PAGE,
        query: { tab: 'columns', filter },
        look: true,
      };
    }
    if (c.status !== 'fail') return null;
    if (firstQuestion(c, this.store.values)) return { kind: 'fix' };
    if (c.id === MODE_CHECK) {
      // The rules name who gets real values, and take the reason for it.
      if (c.code === 'real_without_reason') {
        return { kind: 'link', query: {}, ...rulesDoor() };
      }
      if (this.store.maskingMode === 'on') return null;
      return { kind: 'link', path: MASKING_PAGE, query: {} };
    }
    if (isOnServer(c)) return { kind: 'ask' };
    // Its setting is made and counts later: who gets what is changed there.
    if (this.store.byCaller && c.code === 'waits_for_masking') {
      return { kind: 'link', path: MASKING_PAGE, query: {} };
    }
    if (OWN_FIX.includes(c.id)) return { kind: 'fix' };
    const column = this.store.unexplainedIn(c);
    if (column.length) {
      return { kind: 'link', path: MASKING_PAGE, query: { column } };
    }
    const link = fixLink(c.fix?.route);
    if (link) return { kind: 'link', ...link };
    return c.fix?.kind === 'none' ? { kind: 'ask' } : null;
  }

  /** The tables that show best what everybody gets, one for each API: real
   *  records before made-up ones, then where callers differ, what an app reads
   *  and what is known for sure. The API the baseline is about comes first. */
  private best(d: BaselineDetail): PersonalColumn[] {
    const { columns = [], unread } = this.store.facts?.impact ?? {};
    const differ = rankTables(this.store.values).filter(t => t.differs);
    const worth = (c: PersonalColumn) =>
      (c.service === d.suggestedService ? 16 : 0) +
      (isSample(c.service) ? 0 : 8) +
      (differ.some(t => t.service === c.service && t.table === c.table)
        ? 4
        : 0) +
      (unread?.some(({ id }) => id === c.id) ? 0 : 2) +
      (c.verdict === 'masked' ? 1 : 0);
    return strictestFirst(columns).sort((a, b) => worth(b) - worth(a));
  }

  private shown?: { of: unknown[]; best: PersonalColumn | null };

  /** What the page for management opens with. */
  toCompare(d: BaselineDetail): PersonalColumn | null {
    const of = [d.suggestedService, this.store.facts];
    if (!this.shown?.of.every((part, i) => part === of[i])) {
      this.shown = { of, best: this.best(d)[0] ?? null };
    }
    return this.shown.best;
  }

  /** The page for management is being put together. */
  preparing = false;

  /** Asks for one record as each caller and opens the page for a meeting. */
  async compare(d: BaselineDetail, c: PersonalColumn): Promise<void> {
    if (this.preparing) return;
    this.preparing = true;
    const opener = dialogOpener();
    const apis = [
      ...new Map(
        this.best(d).map(({ service, serviceLabel: label }) => [
          service,
          { service, label },
        ])
      ).values(),
    ];
    try {
      const data = await this.sheetOf(d, c.service);
      if (this.gone) return;
      const { openCompareSheet } =
        await import('src/app/shared/compare/open-compare-sheet');
      await openCompareSheet(
        this.dialog,
        {
          ...data,
          apis,
          read: service => this.sheetOf(d, service),
        },
        opener
      );
    } finally {
      this.preparing = false;
    }
  }

  /** The page about one API; its first table that has a record to show. */
  private async sheetOf(
    d: BaselineDetail,
    service: string
  ): Promise<CompareSheetData> {
    const { store, injector } = this;
    const { DfCompareService } =
      await import('src/app/shared/compare/df-compare.service');
    const api = injector.get(DfCompareService);
    const columns = this.best(d).filter(c => c.service === service);
    const tables = [...new Set(columns.map(({ table }) => table))];
    let subject = await firstValueFrom(api.read(service, tables[0]));
    for (const table of tables.slice(1, MOST_TRIED)) {
      if (subject.records.length) break;
      const next = await firstValueFrom(api.read(service, table));
      if (next.records.length) subject = next;
    }
    const compared = await firstValueFrom(api.forMeeting(subject));
    const user = injector.get(DfUserDataService).userData;
    const { pass, checked } = countChecks(d.controls);
    return {
      service,
      api: columns[0].serviceLabel,
      person: user?.name || user?.email || '',
      subject,
      compared,
      sample: isSample(service),
      compliance: {
        name: d.name,
        pass,
        checked,
        open: openByHarm(d.controls)
          .slice(0, 3)
          .map(one => ({ title: titleOf(one), who: store.actor(one) })),
      },
    };
  }

  /** "Our baseline, chosen by Dora Hale" */
  chosenWords(d: BaselineDetail): string {
    return d.chosenBy
      ? this.store.t('chosenBy', { name: d.chosenBy })
      : this.store.t('chosen');
  }

  trackingSince(d: BaselineDetail): string {
    return d.adoptedAt
      ? this.store.t('trackingSince', { when: shortWhen(d.adoptedAt) })
      : this.store.t('tracking');
  }

  /**
   * Apply does something: adopt, change settings, or fix a failing check
   * that Apply fixes (`changes` may leave it out). Never hidden while such a check fails.
   */
  canApply(d: BaselineDetail): boolean {
    // Rules that match nothing would change nothing.
    if (d.changes.length && !this.matter(d).length && this.store.canChoose) {
      return false;
    }
    return (
      !d.adopted ||
      d.changes.length > 0 ||
      // Newer servers list all that Apply does.
      (!this.store.canChoose &&
        d.controls.some(c => c.status === 'fail' && c.fix?.kind === 'apply'))
    );
  }

  /** What Apply changes now. */
  matter = (d: BaselineDetail): BaselineChange[] => d.changes.filter(matters);

  /** The button and the question it asks have the same name. */
  applyLabel(d: BaselineDetail): string {
    return this.matter(d).length || d.adopted
      ? this.store.t('applyName', { name: d.name })
      : this.store.t('track');
  }

  // -------------------------------------------------------------- actions

  run(d: BaselineDetail, c: BaselineControl, a: CheckAction): void {
    if (this.store.busy) return;
    if (a.kind === 'ask') this.ask(d, c);
    else if (a.kind === 'fix') this.fix(d, c);
  }

  /** Asks in the dialog of Data masking, which shows the effect first. */
  private askValues(question: ValuesDialogData, then: () => void): void {
    const sub = this.injector
      .get(DfValuesDialog)
      .open(question)
      .subscribe(request => {
        if (request) this.store.setValues(request, then);
      });
    this.subs.push(sub);
  }

  /** All who are meant at once, instead of one after the other. */
  private askReaders(d: BaselineDetail, c: BaselineControl): void {
    const data: ReadersDialogData = {
      title: titleOf(c),
      adminsOnly: ADMIN_CHECKS.includes(c.id) && c.code !== 'waits_for_masking',
      rehearses: this.store.has('rehearsal'),
      read: () => this.store.findingReaders(d.id, c.id),
      ...(this.store.has('readers_change') && {
        after: (change: ValuesRequest) =>
          this.store.checksAfter(d, c.id, change),
      }),
      real: this.store.withReal,
      keysReal: this.store.values?.newKeys === 'real',
      undecided: this.store.undecidedOut,
    };
    this.dialog
      .open<
        DfComplianceReadersDialogComponent,
        ReadersDialogData,
        ValuesRequest | null
      >(DfComplianceReadersDialogComponent, {
        data,
        ...DF_DIALOG[data.rehearses ? 'large' : 'middle'],
      })
      .afterClosed()
      .subscribe(request => {
        if (request) {
          this.store.setValues(request, () => this.store.sayState(c.id));
        }
      });
  }

  private fix(d: BaselineDetail, c: BaselineControl): void {
    const facts = this.store.facts;
    const question = firstQuestion(c, this.store.values);
    if (question && this.store.has('finding_readers') && hasReaders(c.id)) {
      this.askReaders(d, c);
      return;
    }
    if (question) {
      this.askValues(question, () => this.store.sayState(c.id));
      return;
    }
    const tab = c.id === 'masking.format' ? 'masks' : 'access';
    const fix = facts && checkFix(c, d, facts, this.store.formatNames);
    // No single setting puts it right: the page where a person decides.
    if (!fix) {
      this.router.navigate([MASKING_PAGE], { queryParams: { tab } });
      return;
    }
    const data: FixDialogData = {
      title: titleOf(c),
      fix,
      later: this.store.maskingMode === 'on' ? null : this.store.byCaller,
      known: !!facts.values,
      columns: this.store.has('rehearsal') ? columnsOf(fix, facts) : null,
      after: fixAfter(fix, d, facts, this.store.maskingMode === 'on'),
    };
    this.dialog
      .open(DfComplianceFixDialogComponent, {
        data,
        ...DF_DIALOG[data.columns ? 'large' : 'small'],
      })
      .afterClosed()
      .subscribe(ok => {
        if (ok) this.store.runFix(c.id, fix);
      });
  }

  private ask(d: BaselineDetail, c: BaselineControl): void {
    const t = (key: string, params?: Record<string, unknown>) =>
      this.store.t(`ask.${key}`, params);
    const { origin, pathname } = location;
    const page = `${origin}${pathname}#${MASKING_PAGE.replace('data-masking', 'compliance')}?baseline=${d.id}`;
    const data: AskDialogData = {
      title: titleOf(c),
      text: [
        t('intro', { instance: origin }),
        '',
        t('check', { title: c.title, name: d.name }),
        ...(this.store.plain(c)
          ? [t('means', { words: this.store.plain(c) })]
          : []),
        ...(c.detail ? [t('found', { detail: c.detail })] : []),
        ...(c.refs.length ? [t('refs', { refs: c.refs.join(', ') })] : []),
        '',
        t('after', { page }),
      ].join('\n'),
      link: fixLink(c.fix?.route),
      who: this.store.askedAbout(c)?.who ?? '',
      noted: !!this.store.askedAbout(c),
      note: who => this.store.noteAsked(c, who),
    };
    this.dialog.open(DfComplianceAskDialogComponent, {
      data,
      ...DF_DIALOG.middle,
    });
  }

  onNext(step: StatusNext): void {
    if (step === 'scan') this.store.startScan();
    else if (step === 'review')
      this.router.navigate([MASKING_PAGE], {
        queryParams: stateLink('check').query,
      });
    else
      this.router.navigate([
        '/',
        ROUTES.API_CONNECTIONS,
        ROUTES.API_TYPES,
        ROUTES.DATABASE,
        ROUTES.CREATE,
      ]);
  }

  showReport(open: boolean): void {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { report: open ? 1 : null, api: null },
      queryParamsHandling: 'merge',
    });
  }

  reportOn(api: string | null): void {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { api },
      queryParamsHandling: 'merge',
    });
  }

  apply(d: BaselineDetail): void {
    if (this.store.busy) return;
    const data: ApplyDialogData = {
      name: d.name,
      changes: this.matter(d),
      later: countLater(this.matter(d), this.store.values).map(({ id }) => id),
      idle: d.changes.filter(change => !matters(change)),
      rules$: d.changes.some(c => c.id.startsWith('rule:'))
        ? this.store.rulesOf(d.id)
        : undefined,
    };
    this.dialog
      .open<DfComplianceApplyDialogComponent, ApplyDialogData, ApplyAnswer>(
        DfComplianceApplyDialogComponent,
        {
          data,
          ...DF_DIALOG.middle,
        }
      )
      .afterClosed()
      .subscribe(answer => {
        if (answer === 'newKeys') {
          // Then the same list again, now with an effect.
          this.askValues({ defaults: 'newKeys', to: 'masked' }, () => {
            const now = this.store.detail;
            if (now && !this.gone) this.apply(now);
          });
        } else if (answer) {
          this.store.apply(d.id).subscribe({ error: () => undefined });
        }
      });
  }

  stop(d: BaselineDetail): void {
    this.store.stopTracking(d.id);
  }

  exportReport(d: BaselineDetail, format: ReportFormat): void {
    this.store.exportReport(d.id, format);
  }

  trackState = (_: number, g: CheckGroup) => g.id;
  trackGroup = (_: number, g: { vertical: string }) => g.vertical;
  trackBaseline = (_: number, b: BaselineSummary) => b.id;
  trackControl = (_: number, c: BaselineControl) => c.id;
  trackRef = (_: number, r: string) => r;
}
