import {
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  OnDestroy,
  OnInit,
  Output,
  inject,
} from '@angular/core';
import {
  DOCUMENT,
  DatePipe,
  NgFor,
  NgIf,
  NgTemplateOutlet,
} from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfEmptyStateComponent } from 'src/app/shared/components/df-empty-state/df-empty-state.component';
import { DfSkeletonComponent } from 'src/app/shared/components/df-skeleton/df-skeleton.component';
import { DfSystemConfigDataService } from 'src/app/shared/services/df-system-config-data.service';
import { uncheckedWhy } from 'src/app/adf-data-masking/column-state';
import {
  ImpactCaller,
  PersonalColumn,
  columnNames,
} from 'src/app/adf-data-masking/masking-impact';
import { ComplianceStore, today } from '../compliance.store';
import { ExportFacts, countChecks } from '../compliance-truth';
import {
  BaselineControl,
  BaselineDetail,
  ControlStatus,
} from '../compliance.types';

const LIGHT: Record<ControlStatus, 'ok' | 'warn' | 'open' | 'idle'> = {
  pass: 'ok',
  fail: 'open',
  inactive: 'warn',
  empty: 'idle',
  manual: 'idle',
  na: 'idle',
};
const PRINTING = 'cp-printing';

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
    TranslocoPipe,
    DfEmptyStateComponent,
    DfSkeletonComponent,
  ],
  templateUrl: './df-compliance-report.component.html',
  styleUrls: ['./df-compliance-report.component.scss'],
})
export class DfComplianceReportComponent implements OnInit, OnDestroy {
  @Input({ required: true }) store!: ComplianceStore;
  @Input() detail?: BaselineDetail;
  @Output() back = new EventEmitter<void>();

  private document = inject(DOCUMENT);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly version = inject(DfSystemConfigDataService).environment.platform
    ?.version;

  /** Fixed when the page opens: the report is of one moment. */
  from!: ExportFacts;
  readonly names = columnNames;
  private sheet: HTMLElement | null = null;
  private title = '';
  private wasDark = false;

  ngOnInit(): void {
    this.from = this.store.exportFacts;
  }

  ngOnDestroy(): void {
    this.afterPrint();
  }

  get counts() {
    return countChecks(this.detail?.controls ?? []);
  }

  light(c: BaselineControl): string {
    return LIGHT[c.status];
  }

  finding(c: BaselineControl): string | null {
    if (c.status === 'inactive') return this.store.inactiveWords;
    return c.status === 'empty' ? this.store.t('finding.empty') : c.detail;
  }

  /** Everything a person still has to do, worst first. */
  openItems(d: BaselineDetail): BaselineControl[] {
    const rank: ControlStatus[] = ['fail', 'inactive', 'empty'];
    return rank.flatMap(s => d.controls.filter(c => c.status === s));
  }

  byStatus(d: BaselineDetail, ...states: ControlStatus[]): BaselineControl[] {
    return d.controls.filter(c => states.includes(c.status));
  }

  /** What a call for this column returns today. */
  returnedAs(c: PersonalColumn): string {
    if (this.store.maskingMode !== 'on') return this.store.t('report.real');
    return this.store.formatNames[c.format ?? 'redact'] ?? c.format ?? '';
  }

  readers(c: PersonalColumn): string {
    const callers = this.store.impact?.callers;
    if (!callers) return this.store.t('report.unknown');
    const names = callers
      .filter(k => [...k.masked, ...k.real].some(x => x.id === c.id))
      .map(k => k.name);
    return names.length ? names.join(', ') : this.store.t('report.noKey');
  }

  reads(k: ImpactCaller): string {
    return columnNames([...k.masked, ...k.real], 6);
  }

  /** Tables with the columns nothing was recognized in. */
  get unchecked(): Array<{ table: string; columns: string }> {
    const out = new Map<string, string[]>();
    for (const c of this.store.facts?.all ?? []) {
      if (!uncheckedWhy(c)) continue;
      const table = `${c.service}.${c.table}`;
      out.set(table, [...(out.get(table) ?? []), c.column]);
    }
    return [...out].map(([table, columns]) => ({
      table,
      columns: columns.join(', '),
    }));
  }

  get ready(): boolean {
    const s = this.store;
    return !!this.detail && !!s.overview && (!!s.facts || s.factsFailed);
  }

  print(): void {
    window.print();
  }

  /**
   * The app scrolls inside its own frame, which would cut the paper after one
   * page: print a copy that hangs directly under the body, in light colors.
   */
  @HostListener('window:beforeprint')
  beforePrint(): void {
    const page = this.host.nativeElement.querySelector('.page');
    if (!page || this.sheet) return;
    const { body } = this.document;
    this.sheet = this.document.createElement('div');
    this.sheet.className = 'cp-sheet';
    this.sheet.appendChild(page.cloneNode(true));
    body.appendChild(this.sheet);
    this.wasDark = body.classList.contains('dark-theme');
    body.classList.remove('dark-theme');
    body.classList.add(PRINTING);
    // The name the browser gives the PDF.
    this.title = this.document.title;
    this.document.title = `${this.detail?.name} ${this.from.instance} ${today()}`;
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
  trackColumn = (_: number, c: PersonalColumn) => c.id;
  trackKey = (_: number, k: ImpactCaller) => k.keyId;
}
