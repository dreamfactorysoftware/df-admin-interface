import { NgFor, NgIf } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  Input,
  OnInit,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoPipe } from '@ngneat/transloco';
import { readMaskingNotice } from 'src/app/adf-data-explorer/masking-notice';
import { DfArrivesComponent } from 'src/app/shared/access/df-arrives.component';
import { Arrives, arrivedAs } from 'src/app/shared/access/what-arrives';
import { Answer, Cell, readRows } from 'src/app/shared/live/live-data';
import { addressOf } from 'src/app/shared/live/tries';
import { normalizeError } from 'src/app/shared/utilities/app-error';
import { VERBATIM_KEYS, silent } from 'src/app/shared/utilities/http-contexts';

/** So many are enough to know a table by. */
const ROWS = 5;

/** The first rows of a table, as whoever is signed in gets them. It reads when
 *  it is put on a page, so a press puts it there. */
@Component({
  selector: 'df-table-rows',
  standalone: true,
  imports: [NgFor, NgIf, TranslocoPipe, DfArrivesComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div *ngIf="answer()?.rows?.length; else says" class="scroll" tabindex="0">
      <table>
        <thead>
          <tr>
            <th *ngFor="let name of answer()!.columns" scope="col">
              {{ name }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr *ngFor="let row of answer()!.rows">
            <td *ngFor="let cell of row">
              <df-arrives [value]="arrives(cell)" [chars]="11"></df-arrives>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <ng-template #says>
      <p role="status">
        {{
          problem() ||
            ((answer() ? 'draft.live.noRows' : 'draft.connected.reads')
              | transloco)
        }}
      </p>
    </ng-template>
  `,
  styles: [
    `
      .scroll {
        overflow-x: auto;
      }
      table {
        border-collapse: collapse;
      }
      th,
      td {
        max-width: var(--df-field-m);
        height: var(--df-row-dense);
        padding: var(--df-gap-word) var(--df-gap-item) var(--df-gap-word) 0;
        overflow: hidden;
        border-bottom: 1px solid var(--df-border);
        font: var(--df-type-body);
        text-align: left;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      th {
        color: var(--df-text-2);
        font: var(--df-type-small);
      }
      p {
        margin: 0;
        color: var(--df-text-2);
      }
    `,
  ],
})
export class DfTableRowsComponent implements OnInit {
  @Input({ required: true }) api = '';
  @Input({ required: true }) table = '';

  private http = inject(HttpClient);
  private destroyRef = inject(DestroyRef);
  readonly answer = signal<Pick<Answer, 'columns' | 'rows'> | null>(null);
  readonly problem = signal('');

  ngOnInit(): void {
    this.http
      .get<{ resource?: Record<string, unknown>[] }>(
        addressOf(this.api, this.table),
        {
          params: { limit: ROWS },
          observe: 'response',
          context: silent().set(VERBATIM_KEYS, true),
        }
      )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ body, headers }) =>
          this.answer.set(
            readRows(body?.resource ?? [], readMaskingNotice(headers))
          ),
        error: error => this.problem.set(normalizeError(error).message),
      });
  }

  arrives = (cell: Cell): Arrives =>
    arrivedAs(cell.kind === 'null' ? null : cell.text, cell.kind === 'masked');
}
