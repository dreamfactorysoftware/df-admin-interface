import {
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
} from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoModule } from '@ngneat/transloco';
import { DfCodeTextDirective } from 'src/app/shared/components/df-try-it/df-code-text.directive';
import {
  FieldInfo,
  TableSchemaResponse,
} from './services/data-explorer.service';

interface Entry {
  name: string;
  field?: FieldInfo;
  /** null for a database NULL. */
  text: string | null;
  json: boolean;
  hidden: boolean;
}

/** One record in full. */
@Component({
  selector: 'df-row-detail',
  standalone: true,
  imports: [
    NgIf,
    NgFor,
    MatButtonModule,
    MatIconModule,
    TranslocoModule,
    DfCodeTextDirective,
  ],
  styleUrls: ['./df-side-panel.scss'],
  template: `
    <ng-container *transloco="let t; scope: 'dataExplorer'">
      <div class="panel-head">
        <h3>{{ t('dataExplorer.record') }}</h3>
        <button
          mat-icon-button
          type="button"
          [attr.aria-label]="t('dataExplorer.close')"
          (click)="closeClicked.emit()">
          <mat-icon svgIcon="close"></mat-icon>
        </button>
      </div>

      <dl>
        <ng-container *ngFor="let entry of entries; trackBy: trackByName">
          <dt>
            <span class="df-name">{{ entry.name }}</span>
            <small>{{ entry.field?.dbType }}</small>
          </dt>
          <dd class="panel-value">
            <i
              *ngIf="entry.hidden"
              class="df-real"
              role="img"
              [attr.aria-label]="t('dataExplorer.personal.hidden')"
              [title]="t('dataExplorer.personal.hidden')"
              >{{ 'valuesState.word' | transloco }}</i
            >
            <pre
              *ngIf="entry.json && !entry.hidden; else plain"
              class="df-code"><code [dfCodeText]="entry.text"></code></pre>
            <ng-template #plain>
              <span
                *ngIf="!entry.hidden"
                [class.is-null]="entry.text === null"
                >{{ entry.text ?? 'NULL' }}</span
              >
            </ng-template>
            <button
              *ngIf="
                !entry.hidden &&
                entry.field?.isForeignKey &&
                entry.field?.refTable as table
              "
              type="button"
              class="df-link df-name"
              (click)="navigateToTable.emit(table)">
              {{ table }}.{{ entry.field?.refField }}
            </button>
          </dd>
        </ng-container>
      </dl>
    </ng-container>
  `,
})
export class DfRowDetailComponent implements OnChanges {
  @Input() row: Record<string, unknown> | null = null;
  @Input() schema: TableSchemaResponse | null = null;
  /** Named here, not shown. */
  @Input() hiddenColumns = new Set<string>();
  @Output() closeClicked = new EventEmitter<void>();
  @Output() navigateToTable = new EventEmitter<string>();

  entries: Entry[] = [];

  ngOnChanges(): void {
    this.entries = Object.entries(this.row ?? {}).map(([name, value]) => {
      const json = value !== null && typeof value === 'object';
      return {
        name,
        field: this.schema?.field?.find(
          f => f.name.toLowerCase() === name.toLowerCase()
        ),
        text:
          value === null || value === undefined
            ? null
            : json
              ? JSON.stringify(value, null, 2)
              : String(value),
        json,
        hidden: this.hiddenColumns.has(name) && value !== null,
      };
    });
  }

  trackByName = (_index: number, entry: Entry): string => entry.name;
}
