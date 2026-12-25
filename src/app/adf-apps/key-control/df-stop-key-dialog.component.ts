import { NgFor, NgIf } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { Caller } from 'src/app/shared/access/access.types';
import { formatRelativeTime } from 'src/app/shared/utilities/access-usage';

export interface StopKeyData {
  name: string;
  /** This console calls with it. */
  ownKey: boolean;
  /** Absent when the calls of the key could not be read. */
  caller?: Caller;
}

/** Asks before a key is stopped, naming what will no longer get an answer.
 *  Closes with true. */
@Component({
  selector: 'df-stop-key-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgFor, NgIf, MatButtonModule, MatDialogModule, TranslocoPipe],
  template: `
    <h2 mat-dialog-title>
      {{ 'apps.stop.title' | transloco: { name: data.name } }}
    </h2>
    <mat-dialog-content>
      <p [class.own]="data.ownKey" data-testid="stop-key-effect">
        {{
          (data.ownKey ? 'apps.stop.ownKey' : 'apps.stop.effect') | transloco
        }}
      </p>
      <ul
        class="df-list"
        *ngIf="caller?.topServices?.length"
        data-testid="stop-key-calls">
        <li *ngFor="let top of caller?.topServices">
          <span>{{ top.service }}</span>
          <span class="count">{{
            'apps.stop.calls' | transloco: { count: top.requests }
          }}</span>
        </li>
      </ul>
      <p *ngIf="lastCall">
        {{ 'apps.stop.lastCall' | transloco: { ago: lastCall } }}
      </p>
      <p *ngIf="caller?.usageKnown && !caller?.lastUsedAt">
        {{ 'apps.stop.unused' | transloco }}
      </p>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button mat-dialog-close type="button">
        {{ 'cancel' | transloco }}
      </button>
      <button
        mat-flat-button
        color="warn"
        type="button"
        data-testid="stop-key-confirm"
        [mat-dialog-close]="true">
        {{ 'apps.stop.action' | transloco }}
      </button>
    </mat-dialog-actions>
  `,
  styles: [
    `
      p {
        margin: 0;
      }
      .df-list {
        margin: 16px 0;
      }
      p + p {
        margin-top: 12px;
      }
      li {
        display: flex;
        justify-content: space-between;
        gap: 16px;
        padding: 10px 14px;
      }
      .own {
        color: var(--df-danger);
      }
      .count {
        color: var(--df-text-2);
      }
    `,
  ],
})
export class DfStopKeyDialogComponent {
  readonly data = inject<StopKeyData>(MAT_DIALOG_DATA);
  readonly caller = this.data.caller;
  readonly lastCall = this.caller?.lastUsedAt
    ? formatRelativeTime(
        this.caller.lastUsedAt,
        Date.now(),
        inject(TranslocoService).getActiveLang() || 'en'
      )
    : null;
}
