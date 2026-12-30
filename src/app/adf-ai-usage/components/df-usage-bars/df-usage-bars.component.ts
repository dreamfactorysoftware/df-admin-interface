import { DecimalPipe, NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { formatRate, formatUSD } from '../../utils/cost';

export interface UsageBarRow {
  key: string;
  label: string;
  requests: number;
  /** Tokens, or bytes for MCP traffic. Absent when the server has none. */
  input?: number;
  output?: number;
  costUsd?: number;
  costPer1k?: number;
  /** Clicking the name toggles a page filter. */
  filterable?: boolean;
}

interface Column {
  label: string;
  /** Left out on phones. */
  wide?: boolean;
  value: (r: UsageBarRow) => string;
}
interface ViewRow {
  row: UsageBarRow;
  color: string | null;
  width: number;
  cells: string[];
  selected: boolean;
}

const COUNT = new Intl.NumberFormat('en-US');

export function formatBytes(v: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000;
    i++;
  }
  return `${i && v < 100 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

/** A ranking: name with a bar, then the numbers. Columns without a single
 *  value in them are left out. */
@Component({
  selector: 'df-usage-bars',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, MatButtonModule, NgFor, NgIf],
  template: `
    <p *ngIf="!rows.length" class="bars__empty">{{ empty }}</p>
    <div class="bars" *ngIf="rows.length">
      <table class="df-table">
        <thead>
          <tr>
            <th scope="col">{{ name }}</th>
            <th
              *ngFor="let c of columns; trackBy: trackColumn"
              scope="col"
              [class.wide]="c.wide">
              {{ c.label }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            *ngFor="let v of visible; trackBy: trackRow"
            [class.bars__row--selected]="v.selected"
            (mouseenter)="rowHover.emit(v.row.key)"
            (mouseleave)="rowHover.emit(null)">
            <th scope="row">
              <span class="bars__name">
                <button
                  *ngIf="v.row.filterable; else plain"
                  type="button"
                  class="df-link df-name"
                  [attr.aria-pressed]="v.selected"
                  [title]="v.row.label"
                  (focus)="rowHover.emit(v.row.key)"
                  (blur)="rowHover.emit(null)"
                  (click)="rowClick.emit(v.row)">
                  {{ v.row.label }}
                </button>
                <ng-template #plain>
                  <span class="df-name" [title]="v.row.label">{{
                    v.row.label
                  }}</span>
                </ng-template>
              </span>
              <!-- In the colour of its columns in the chart above. -->
              <span class="bars__track"
                ><span
                  [style.width.%]="v.width"
                  [style.background]="v.color"></span
              ></span>
            </th>
            <td
              *ngFor="let cell of v.cells; let i = index; trackBy: trackIndex"
              [class.wide]="columns[i].wide">
              {{ cell }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <button
      *ngIf="rows.length > limit"
      type="button"
      mat-button
      class="bars__more"
      (click)="toggleAll()">
      {{ all ? 'Show top ' + limit : 'Show all ' + (rows.length | number) }}
    </button>
  `,
  styleUrls: ['./df-usage-bars.component.scss'],
})
export class DfUsageBarsComponent implements OnChanges {
  /** Heading of the name column: "Model". */
  @Input({ required: true }) name!: string;
  @Input() rows: UsageBarRow[] = [];
  @Input() empty = 'Nothing recorded in this period.';
  /** What input and output count. */
  @Input() unit: 'tokens' | 'bytes' = 'tokens';
  /** Colour per key, where a chart above uses the same members. */
  @Input() colors: Record<string, string> | null = null;
  @Input() otherColor: string | null = null;
  /** Keys that are part of the active filter. */
  @Input() selected: (string | number)[] = [];
  @Input() limit = 8;
  @Output() rowClick = new EventEmitter<UsageBarRow>();
  @Output() rowHover = new EventEmitter<string | null>();

  columns: Column[] = [];
  visible: ViewRow[] = [];
  all = false;
  private ranked: ViewRow[] = [];

  ngOnChanges(): void {
    const rows = this.rows ?? [];
    const has = (f: (r: UsageBarRow) => number | undefined) =>
      rows.some(r => (f(r) ?? 0) > 0);
    const amount = this.unit === 'bytes' ? formatBytes : COUNT.format;
    const bytes = this.unit === 'bytes';
    const cost = has(r => r.costUsd);
    const volume = has(r => (r.input ?? 0) + (r.output ?? 0));

    this.columns = [
      { label: 'Requests', value: r => COUNT.format(r.requests) },
    ];
    if (volume) {
      this.columns.push(
        {
          label: bytes ? 'Received' : 'Input tokens',
          wide: cost,
          value: r => amount(r.input ?? 0),
        },
        {
          label: bytes ? 'Sent' : 'Output tokens',
          wide: cost,
          value: r => amount(r.output ?? 0),
        }
      );
    }
    if (has(r => r.costPer1k)) {
      this.columns.push({
        label: 'Cost per 1K',
        wide: true,
        value: r => formatRate(r.costPer1k ?? 0),
      });
    }
    if (cost) {
      this.columns.push({
        label: 'Cost',
        value: r => formatUSD(r.costUsd ?? 0),
      });
    }

    // Rank by what the chart shows: cost, else tokens, else requests.
    const measure = (r: UsageBarRow): number =>
      cost
        ? (r.costUsd ?? 0)
        : volume && !bytes
          ? (r.input ?? 0) + (r.output ?? 0)
          : r.requests;
    const max = Math.max(1e-12, ...rows.map(measure));
    const selected = this.selected.map(String);
    this.ranked = [...rows]
      .sort((a, b) => measure(b) - measure(a))
      .map(row => ({
        row,
        color: this.colors ? (this.colors[row.key] ?? this.otherColor) : null,
        width: (measure(row) / max) * 100,
        cells: this.columns.map(c => c.value(row)),
        selected: selected.includes(row.key),
      }));
    this.slice();
  }

  toggleAll(): void {
    this.all = !this.all;
    this.slice();
  }

  private slice(): void {
    this.visible = this.all ? this.ranked : this.ranked.slice(0, this.limit);
  }

  trackRow(_: number, v: ViewRow): string {
    return `${v.row.key}|${v.row.label}`;
  }

  trackColumn(_: number, c: Column): string {
    return c.label;
  }

  trackIndex(i: number): number {
    return i;
  }
}
