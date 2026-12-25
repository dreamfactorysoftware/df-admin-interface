import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { NgClass, NgFor, NgIf, NgTemplateOutlet } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { TranslocoPipe } from '@ngneat/transloco';
import { Subscription, filter, map, take, timer } from 'rxjs';
import { DfEmptyStateComponent } from 'src/app/shared/components/df-empty-state/df-empty-state.component';
import { DfPaywallComponent } from 'src/app/shared/components/df-paywall/df-paywall.component';
import { DfSkeletonComponent } from 'src/app/shared/components/df-skeleton/df-skeleton.component';
import { DfDmStatusComponent } from 'src/app/adf-data-masking/df-dm-status/df-dm-status.component';
import { StatusNext } from 'src/app/adf-data-masking/df-dm-status/dm-status';
import { DfTurnOnMasking } from 'src/app/adf-data-masking/df-dm-turn-on/df-dm-turn-on-dialog.component';
import {
  MaskingImpact,
  previewReaders,
} from 'src/app/adf-data-masking/masking-impact';
import { ROUTES } from 'src/app/shared/types/routes';
import { OWN_FIX, checkFix, isOnServer } from '../check-fix';
import { CheckCounts, countChecks } from '../compliance-truth';
import { ComplianceStore, fixLink } from '../compliance.store';
import {
  BaselineControl,
  BaselineDetail,
  BaselineSummary,
  ControlStatus,
  ReportFormat,
} from '../compliance.types';
import {
  ApplyDialogData,
  ApplyDialogResult,
  DfComplianceApplyDialogComponent,
} from './df-compliance-apply-dialog.component';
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

/** The check that only "Apply with masking turned on" fixes. */
const MODE_CHECK = 'masking.mode';

/** One action for an open check. */
export type CheckAction =
  | { kind: 'link'; path: string; query: Record<string, string> }
  /** Changes this one setting. */
  | { kind: 'fix' }
  | { kind: 'turnOn' }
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
const MASKING_PAGE = '/api-security/data-masking';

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
    MatIconModule,
    MatMenuModule,
    MatProgressBarModule,
    MatSelectModule,
    TranslocoPipe,
    DfEmptyStateComponent,
    DfPaywallComponent,
    DfSkeletonComponent,
    DfDmStatusComponent,
    DfComplianceReportComponent,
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
  private turnOnMasking = inject(DfTurnOnMasking);

  /** No security_baseline resource: the shared paywall instead. */
  paywall = false;
  /** Manual checks start collapsed; reset when the baseline changes. */
  manualOpen = false;
  /** ?report=1: the printable page in place of the checks. */
  report = false;
  private subs: Subscription[] = [];

  ngOnInit(): void {
    this.subs.push(
      this.route.data.subscribe(d => {
        this.paywall = d?.['data'] === 'paywall';
        if (!this.paywall && !this.store.baselines) {
          this.store.load(this.route.snapshot.queryParamMap.get('baseline'));
          this.store.loadFacts();
        }
      }),
      this.route.queryParamMap.subscribe(q => {
        const id = q.get('baseline');
        this.report = q.get('report') === '1';
        if (id && id !== this.store.selectedId && this.store.baselines) {
          this.manualOpen = false;
          this.store.select(id);
        }
      })
    );
  }

  ngOnDestroy(): void {
    this.subs.forEach(s => s.unsubscribe());
  }

  select(id: string): void {
    if (id === this.store.selectedId) return;
    this.manualOpen = false;
    this.store.select(id);
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { baseline: id },
      queryParamsHandling: 'merge',
      replaceUrl: true,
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
      b.adopted ? this.store.t('tracking') : '',
      n ? this.store.t('scoreLabel', { pass: n.pass, total: n.checked }) : '',
    ]
      .filter(Boolean)
      .join(', ');
  }

  /** Checks the score counts, in server order; n/a ones trail, muted. */
  automated(d: BaselineDetail): BaselineControl[] {
    const live = d.controls.filter(
      c => c.status !== 'manual' && c.status !== 'na'
    );
    const na = d.controls.filter(c => c.status === 'na');
    return [...live, ...na];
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
   * Under the title: what was found, or why the setting does nothing yet. A
   * passing check's detail only restates its title, so it stays out.
   */
  finding(c: BaselineControl): string | null {
    if (c.status === 'pass') return null;
    if (c.status === 'inactive') return this.store.inactiveWords;
    return c.status === 'empty' ? this.store.t('finding.empty') : c.detail;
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
    if (c.status !== 'fail') return null;
    if (c.id === MODE_CHECK) {
      if (this.store.maskingMode === 'on') return null;
      return this.store.offerTurnOn
        ? { kind: 'turnOn' }
        : { kind: 'link', path: MASKING_PAGE, query: {} };
    }
    if (isOnServer(c)) return { kind: 'ask' };
    if (OWN_FIX.includes(c.id)) return { kind: 'fix' };
    const link = fixLink(c.fix?.route);
    if (link) return { kind: 'link', ...link };
    return c.fix?.kind === 'none' ? { kind: 'ask' } : null;
  }

  trackingSince(d: BaselineDetail): string {
    return d.adoptedAt
      ? this.store.t('trackingSince', { when: shortWhen(d.adoptedAt) })
      : this.store.t('tracking');
  }

  /**
   * Apply does something: adopt, change settings, or fix a failing check
   * that Apply fixes (masking.mode needs it with masking turned on, which
   * `changes` leaves out). Never hidden while such a check fails.
   */
  canApply(d: BaselineDetail): boolean {
    return (
      !d.adopted ||
      d.changes.length > 0 ||
      d.controls.some(c => c.status === 'fail' && c.fix?.kind === 'apply')
    );
  }

  applyKey(d: BaselineDetail): string {
    const n = d.changes.length;
    return `compliance.${n > 1 ? 'applyN' : n ? 'applyOne' : 'apply'}`;
  }

  // -------------------------------------------------------------- actions

  run(d: BaselineDetail, c: BaselineControl, a: CheckAction): void {
    if (this.store.busy) return;
    if (a.kind === 'turnOn') this.askTurnOn();
    else if (a.kind === 'ask') this.ask(d, c);
    else if (a.kind === 'fix') this.fix(d, c);
  }

  private fix(d: BaselineDetail, c: BaselineControl): void {
    const facts = this.store.facts;
    const tab = c.id === 'masking.format' ? 'masks' : 'access';
    const fix =
      facts &&
      checkFix(
        c,
        d,
        facts,
        previewReaders(facts.people, facts.services).now,
        this.store.formatNames
      );
    // No single setting puts it right: the page where a person decides.
    if (!fix) {
      this.router.navigate([MASKING_PAGE], { queryParams: { tab } });
      return;
    }
    const data: FixDialogData = {
      title: c.title,
      fix,
      mode: this.store.maskingMode,
      known: facts.impact.callers !== null && facts.impact.logKnown,
    };
    this.dialog
      .open(DfComplianceFixDialogComponent, {
        data,
        autoFocus: 'dialog',
        width: '520px',
        maxWidth: 'calc(100vw - 32px)',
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
      title: c.title,
      text: [
        t('intro', { instance: origin }),
        '',
        t('check', { title: c.title, name: d.name }),
        ...(c.detail ? [t('found', { detail: c.detail })] : []),
        ...(c.refs.length ? [t('refs', { refs: c.refs.join(', ') })] : []),
        '',
        t('after', { page }),
      ].join('\n'),
      link: fixLink(c.fix?.route),
    };
    this.dialog.open(DfComplianceAskDialogComponent, {
      data,
      autoFocus: 'dialog',
      width: '600px',
      maxWidth: 'calc(100vw - 32px)',
    });
  }

  private askTurnOn(): void {
    const s = this.store;
    const o = s.overview;
    if (!o) return;
    this.turnOnMasking
      .ask({
        columns: s.plural('columns', o.counts.masked + o.counts.review),
        databases: s.plural('databases', s.facts?.impact.databases ?? 0),
        review: o.counts.review,
        seesReal: o.you.seesRealValues,
        canLower: o.you.canGrant,
        impact$: timer(0, 200).pipe(
          map((): MaskingImpact | null => s.impact),
          filter(impact => !!impact),
          take(1)
        ),
      })
      .subscribe(ok => {
        if (ok) s.turnOn();
      });
  }

  onNext(step: StatusNext): void {
    if (step === 'turnOn') this.askTurnOn();
    else if (step === 'scan') this.store.startScan();
    else if (step === 'review')
      this.router.navigate([MASKING_PAGE], {
        queryParams: { filter: 'review' },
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
      queryParams: { report: open ? 1 : null },
      queryParamsHandling: 'merge',
    });
  }

  apply(d: BaselineDetail, turnOn = false): void {
    if (this.store.busy) return;
    const offerTurnOn = this.store.offerTurnOn;
    const data: ApplyDialogData = {
      name: d.name,
      changes: d.changes,
      offerTurnOn,
      turnOn: offerTurnOn && turnOn,
      changesOn$: offerTurnOn ? this.store.changesWithModeOn(d.id) : undefined,
    };
    this.dialog
      .open<
        DfComplianceApplyDialogComponent,
        ApplyDialogData,
        ApplyDialogResult | undefined
      >(DfComplianceApplyDialogComponent, {
        data,
        autoFocus: 'dialog',
        width: '520px',
        maxWidth: 'calc(100vw - 32px)',
      })
      .afterClosed()
      .subscribe(res => {
        if (!res) return;
        this.store
          .apply(d.id, res.turnOn)
          .subscribe({ error: () => undefined });
      });
  }

  stop(d: BaselineDetail): void {
    this.store.stopTracking(d.id);
  }

  exportReport(d: BaselineDetail, format: ReportFormat): void {
    this.store.exportReport(d.id, format);
  }

  trackGroup = (_: number, g: { vertical: string }) => g.vertical;
  trackBaseline = (_: number, b: BaselineSummary) => b.id;
  trackControl = (_: number, c: BaselineControl) => c.id;
  trackRef = (_: number, r: string) => r;
}
