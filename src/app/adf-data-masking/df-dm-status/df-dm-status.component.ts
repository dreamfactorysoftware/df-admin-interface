import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  inject,
} from '@angular/core';
import { NgIf } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { MaskingOverview, ServiceTables } from '../data-masking.types';
import { ROUTES } from 'src/app/shared/types/routes';
import { MaskingImpact } from '../masking-impact';
import { DmStatus, StatusNext, dmStatus } from './dm-status';

/**
 * Where a person starts who does not know where to begin: what is true about
 * personal data right now, in words, and the one next step. On every tab of
 * Data Masking and on Compliance.
 */
@Component({
  selector: 'df-dm-status',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIf, RouterLink, MatButtonModule, TranslocoPipe],
  templateUrl: './df-dm-status.component.html',
  styleUrls: ['./df-dm-status.component.scss'],
})
export class DfDmStatusComponent implements OnChanges {
  @Input({ required: true }) overview!: MaskingOverview;
  @Input() services: ServiceTables[] = [];
  /** Null while the keys are being looked up. */
  @Input() impact: MaskingImpact | null = null;
  /** The page below offers the first scan itself. */
  @Input() hideFirstStep = false;
  @Input() busy = false;
  @Output() next = new EventEmitter<StatusNext>();

  private transloco = inject(TranslocoService);
  status: DmStatus | null = null;
  words = { columns: '', callers: '', scanned: '' };
  readonly explorer = `/${ROUTES.API_CONNECTIONS}/${ROUTES.DATA_EXPLORER}`;
  /** A table to see it with one's own eyes, once masking is on. */
  masked: { service: string; table: string } | null = null;

  ngOnChanges(): void {
    this.status = dmStatus(this.overview, this.services, this.impact);
    const s = this.status;
    this.masked = null;
    if (this.overview.mode === 'on') {
      for (const { service, tables } of this.services) {
        const table = tables.find(t => t.columns?.masked > 0);
        if (!table) continue;
        this.masked = { service, table: table.name };
        break;
      }
    }
    if (!s) return;
    const { counts } = this.overview;
    const read = this.services.filter(x => x.scannedAt || x.tables.length);
    this.words = {
      columns: this.plural('columns', s.columns),
      callers: this.plural('keys', s.callers),
      scanned: this.t('inDatabases', {
        columns: this.plural(
          'columns',
          counts.masked + counts.review + counts.clear
        ),
        databases: this.plural('databases', read.length),
      }),
    };
  }

  get step(): StatusNext | null {
    const next = this.status?.next;
    if (!next) return null;
    return this.hideFirstStep && (next === 'scan' || next === 'database')
      ? null
      : next;
  }

  /** "1 column holds", "5 columns hold". */
  one(count: number): string {
    return count === 1 ? 'one' : 'other';
  }

  private t(key: string, params?: Record<string, unknown>): string {
    return this.transloco.translate(`dataMasking.${key}`, params);
  }

  private plural(key: string, count: number): string {
    return this.t(`plural.${key}.${this.one(count)}`, { count });
  }
}
