/** Asks before an action on an MCP server, with the server's name to type when
 *  it cannot be undone. Closes with what was ticked. */
import { DF_DIALOG } from 'src/app/shared/constants/dialog';
import { AsyncPipe, NgFor, NgIf } from '@angular/common';
import { Component, ViewChild, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { Observable, filter, map, tap } from 'rxjs';
import { DfKeysLeftComponent } from '../adf-services/delete-question/df-keys-left.component';
import {
  Ending,
  KeyRef,
} from '../adf-services/delete-question/keys-left.service';
import { dialogOpener } from 'src/app/shared/utilities/dialog-opener';

export interface McpConfirmData {
  title: string;
  text: string;
  /** Names the action: "Stop agent". */
  action: string;
  destructive?: boolean;
  /** This has to be typed first. */
  typeName?: string;
  /** The server that ends: its keys are named, each with a box to stop it. */
  ending?: Ending;
  /** Stopped keys, each with a box to start it as well. */
  starting?: Observable<Array<KeyRef & { together?: boolean }>>;
}

@Component({
  selector: 'df-mcp-confirm-dialog',
  standalone: true,
  imports: [
    AsyncPipe,
    NgFor,
    NgIf,
    FormsModule,
    MatButtonModule,
    MatCheckboxModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    DfKeysLeftComponent,
  ],
  template: `
    <form
      (ngSubmit)="confirm()"
      data-testid="mcp-confirm"
      [attr.aria-label]="data.title">
      <h2 mat-dialog-title>{{ data.title }}</h2>
      <div mat-dialog-content>
        <p>{{ data.text }}</p>
        <df-keys-left *ngIf="data.ending" [ending]="data.ending"></df-keys-left>
        <ng-container *ngIf="starting$ | async as keys">
          <ng-container *ngIf="keys.length">
            <p class="keys">These keys are stopped:</p>
            <ul class="df-list" data-testid="mcp-stopped-keys">
              <li *ngFor="let key of keys; trackBy: trackKey">
                {{ key.name }}
                <mat-checkbox
                  [attr.data-testid]="'mcp-start-key-' + key.id"
                  [aria-label]="'Start the key ' + key.name"
                  [checked]="!!key.together"
                  (change)="choose(key, $event.checked)"
                  >Start</mat-checkbox
                >
              </li>
            </ul>
          </ng-container>
        </ng-container>
        <mat-form-field
          *ngIf="data.typeName"
          appearance="outline"
          subscriptSizing="dynamic">
          <mat-label>Type {{ data.typeName }}</mat-label>
          <input
            matInput
            name="typed"
            autocomplete="off"
            spellcheck="false"
            cdkFocusInitial
            [(ngModel)]="typed"
            data-testid="mcp-confirm-name" />
        </mat-form-field>
      </div>
      <div mat-dialog-actions>
        <button
          mat-flat-button
          type="submit"
          [color]="data.destructive ? 'warn' : 'primary'"
          [disabled]="!ready"
          data-testid="mcp-confirm-action">
          {{ actionText }}
        </button>
        <button
          mat-button
          type="button"
          mat-dialog-close
          [attr.cdkFocusInitial]="data.destructive ? '' : null">
          Cancel
        </button>
      </div>
    </form>
  `,
  styles: [
    `
      p {
        margin: 0 0 var(--df-gap-item);
      }
      p.keys {
        margin-bottom: var(--df-gap-control);
      }
      mat-form-field {
        width: 100%;
      }
      li {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--df-gap-item);
        padding: 0;
        overflow-wrap: anywhere;
      }
    `,
  ],
})
export class DfMcpConfirmDialogComponent {
  readonly data: McpConfirmData = inject(MAT_DIALOG_DATA);
  private ref = inject(MatDialogRef<DfMcpConfirmDialogComponent, KeyRef[]>);
  @ViewChild(DfKeysLeftComponent) private left?: DfKeysLeftComponent;
  typed = '';
  private starting: KeyRef[] = [];
  /** Those that were stopped with the server come ticked. */
  readonly starting$ = this.data.starting?.pipe(
    tap(keys => (this.starting = keys.filter(key => key.together)))
  );

  get chosen(): KeyRef[] {
    return this.left?.chosen() ?? this.starting;
  }

  /** Says everything it does. */
  get actionText(): string {
    const { action, starting } = this.data;
    const count = (keys: KeyRef[]) =>
      keys.length === 1 ? '1 key' : `${keys.length} keys`;
    const gone = this.chosen.filter(key => key.gone);
    const rest = this.chosen.filter(key => !key.gone);
    return [
      action,
      ...(gone.length ? [count(gone)] : []),
      ...(rest.length ? [`${starting ? '' : 'stop '}${count(rest)}`] : []),
    ].join(' and ');
  }

  choose(key: KeyRef, start: boolean): void {
    this.starting = [
      ...this.starting.filter(({ id }) => id !== key.id),
      ...(start ? [key] : []),
    ];
  }

  readonly trackKey = (_: number, { id }: KeyRef): number => id;

  get ready(): boolean {
    return !this.data.typeName || this.typed.trim() === this.data.typeName;
  }

  confirm(): void {
    if (this.ready) this.ref.close(this.chosen);
  }
}

function answer(
  dialog: MatDialog,
  data: McpConfirmData
): Observable<KeyRef[] | '' | undefined> {
  return dialog
    .open<DfMcpConfirmDialogComponent, McpConfirmData, KeyRef[] | ''>(
      DfMcpConfirmDialogComponent,
      {
        data,
        ...DF_DIALOG.small,
        restoreFocus: dialogOpener(),
      }
    )
    .afterClosed();
}

export function mcpConfirm(
  dialog: MatDialog,
  data: McpConfirmData
): Observable<boolean> {
  return answer(dialog, data).pipe(map(yes => !!yes));
}

/** The keys that were ticked; nothing when the answer was no. */
export function mcpAsk(
  dialog: MatDialog,
  data: McpConfirmData
): Observable<KeyRef[]> {
  return answer(dialog, data).pipe(
    filter((keys): keys is KeyRef[] => Array.isArray(keys))
  );
}
