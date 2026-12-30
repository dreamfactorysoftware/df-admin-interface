import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DoCheck,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  inject,
} from '@angular/core';
import { NgIf } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { RealValues } from 'src/app/shared/access/real-values';
import { valuesSaid } from 'src/app/shared/access/values-state';
import { DfDecisionsService } from 'src/app/shared/decisions/df-decisions.service';
import { columnCount } from 'src/app/shared/record/column-count';
import {
  MaskedColumn,
  MaskingOverview,
  ServiceTables,
} from '../data-masking.types';
import { groupCounts, restWords } from '../column-state';
import { DmStatus, StatusNext, dmStatus } from './dm-status';

/**
 * Where a person starts who does not know where to begin: where personal data
 * is, who gets it as it is stored, and the one next step. On Data masking and
 * on Compliance.
 */
@Component({
  selector: 'df-dm-status',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIf, MatButtonModule, TranslocoPipe],
  templateUrl: './df-dm-status.component.html',
  styleUrls: ['./df-dm-status.component.scss'],
})
export class DfDmStatusComponent implements OnChanges, DoCheck {
  @Input({ required: true }) overview!: MaskingOverview;
  @Input() services: ServiceTables[] = [];
  /** Undefined while it is being read, null when that failed. */
  @Input() values: RealValues | null | undefined;
  /** Columns nothing was found in. */
  @Input() unchecked: number | null = null;
  /** Of these, the ones the scan could not look at. */
  @Input() notChecked: number | null = null;
  /** Every column, where the page has them: then those to decide about are
   *  counted as the list counts them. */
  @Input() columns: MaskedColumn[] | null = null;
  /** One API, where the page shows only that. */
  @Input() service: string | null = null;
  /** The page below offers the first scan itself. */
  @Input() hideFirstStep = false;
  @Input() busy = false;
  @Output() next = new EventEmitter<StatusNext>();

  private transloco = inject(TranslocoService);
  private cdr = inject(ChangeDetectorRef);
  private decisions = inject(DfDecisionsService);
  private decided = this.decisions.decided();
  status: DmStatus | null = null;
  sentence = '';

  ngOnChanges(): void {
    this.status = dmStatus(
      this.overview,
      this.services,
      this.values,
      this.decided,
      this.service ?? undefined,
      this.columns?.length ? groupCounts(this.columns).review : undefined
    );
    this.sentence = this.status ? this.said(this.status) : '';
  }

  /** What a person decided can change while the page is open. */
  ngDoCheck(): void {
    const decided = this.decisions.decided();
    if (decided === this.decided) return;
    this.decided = decided;
    if (this.overview) {
      this.ngOnChanges();
      this.cdr.markForCheck();
    }
  }

  private said({ title }: DmStatus): string {
    const { values } = this;
    if (title === 'holds') {
      if (values === null) return this.t('callers.unknown');
      if (values) {
        return valuesSaid(
          values,
          (key, params) => this.transloco.translate(key, params),
          this.service ?? undefined
        );
      }
      const { counts, groups } = this.overview;
      const { masked, review } = groups
        ? { masked: groups.personal, review: groups.decide }
        : counts;
      const count = columnCount(masked, review);
      return count
        ? `${this.transloco.translate(count.key, count.params)}.`
        : '';
    }
    const { counts } = this.overview;
    const read = this.services.filter(x => x.scannedAt || x.tables.length);
    return this.t(`status.${title}`, {
      rest: restWords(this.t.bind(this), this.unchecked, this.notChecked ?? 0),
      scanned: this.t('inDatabases', {
        columns: this.plural(
          'columns',
          counts.masked + counts.review + counts.clear
        ),
        databases: this.plural('databases', read.length),
      }),
    });
  }

  get step(): StatusNext | null {
    const next = this.status?.next;
    if (!next) return null;
    return this.hideFirstStep && next !== 'review' ? null : next;
  }

  private t(key: string, params?: Record<string, unknown>): string {
    return this.transloco.translate(`dataMasking.${key}`, params);
  }

  private plural(key: string, count: number): string {
    return this.t(`plural.${key}.${count === 1 ? 'one' : 'other'}`, { count });
  }
}
