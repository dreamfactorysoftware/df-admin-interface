import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ViewChild,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { DfRehearsalComponent } from 'src/app/shared/rehearsal/df-rehearsal.component';
import type { RehearsalRequest } from 'src/app/shared/rehearsal/rehearsal.types';
import { formatRelativeTime } from 'src/app/shared/utilities/access-usage';
import { DfTypeNameComponent } from './df-type-name.component';
import { KeyUse } from './key-state';

export interface StopKeyData {
  name: string;
  /** This console calls with it. */
  ownKey: boolean;
  /** The server keeps what somebody writes about a change. */
  canNote?: boolean;
  /** The MCP servers that let it in, by name. */
  servers?: string;
  /** Absent when the calls of the key could not be read. */
  use?: KeyUse;
  /** Its calls in the last 24 hours; absent where they are not counted. */
  day?: string;
  /** Null on a server that cannot say what stopping it does. */
  change?: RehearsalRequest | null;
  /** API -> its name for people. */
  labels?: ReadonlyMap<string, string>;
}

export interface StopKeyChoice {
  note: string;
}

/** Asks before a key is stopped, naming what will no longer get an answer. */
@Component({
  selector: 'df-stop-key-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgFor,
    NgIf,
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    TranslocoPipe,
    DfRehearsalComponent,
    DfTypeNameComponent,
  ],
  template: `
    <h2 mat-dialog-title>
      {{ 'apps.stop.title' | transloco: { name: data.name } }}
    </h2>
    <mat-dialog-content>
      <p data-testid="stop-key-effect">
        {{
          (data.ownKey
            ? 'apps.stop.ownKey'
            : data.change
              ? 'apps.stop.again'
              : 'apps.stop.effect'
          ) | transloco
        }}
      </p>
      <p
        *ngIf="!data.ownKey && (data.day || lastCall)"
        data-testid="stop-key-last">
        <ng-container *ngIf="data.day">{{
          'apps.stop.day' | transloco: { count: data.day }
        }}</ng-container>
        <ng-container *ngIf="lastCall">
          {{ 'apps.stop.lastCall' | transloco: { ago: lastCall } }}
        </ng-container>
      </p>
      <df-rehearsal
        *ngIf="data.change as change; else counted"
        [change]="change"
        [labels]="data.labels ?? empty"></df-rehearsal>
      <ng-template #counted>
        <ul
          class="df-list"
          *ngIf="use?.apis?.length"
          data-testid="stop-key-calls">
          <li *ngFor="let api of use?.apis">
            <span>{{ api.service }}</span>
            <span class="count" *ngIf="api.calls !== null">{{
              (use?.since ? 'apps.stop.callsSince' : 'apps.stop.calls')
                | transloco: { count: api.calls }
            }}</span>
          </li>
        </ul>
        <p *ngIf="data.servers" data-testid="stop-key-servers">
          {{ 'apps.stop.servers' | transloco: { names: data.servers } }}
        </p>
        <p *ngIf="use?.since && use?.apis?.length">
          {{ 'apps.stop.since' | transloco: { since: use?.since } }}
        </p>
        <p *ngIf="use?.unused && !data.ownKey">
          {{ 'apps.stop.unused' | transloco }}
        </p>
      </ng-template>
      <mat-form-field
        *ngIf="data.canNote"
        appearance="outline"
        subscriptSizing="dynamic">
        <mat-label>{{ 'apps.stop.note' | transloco }}</mat-label>
        <input
          matInput
          autocomplete="off"
          maxlength="200"
          data-testid="stop-key-note"
          [(ngModel)]="note"
          (keydown.enter)="$event.preventDefault(); stop()" />
      </mat-form-field>
      <df-type-name
        *ngIf="data.ownKey"
        [name]="data.name"
        (fits)="named.set($event)"
        (entered)="stop()"></df-type-name>
    </mat-dialog-content>
    <mat-dialog-actions>
      <button
        mat-flat-button
        color="warn"
        type="button"
        data-testid="stop-key-confirm"
        [attr.cdkFocusInitial]="data.ownKey ? null : ''"
        [attr.aria-disabled]="(data.ownKey && !named()) || null"
        (click)="$event.detail < 2 && stop()">
        {{ 'apps.stop.action' | transloco }}
      </button>
      <button
        mat-button
        mat-dialog-close
        type="button"
        [attr.cdkFocusInitial]="data.ownKey ? '' : null">
        {{ 'cancel' | transloco }}
      </button>
    </mat-dialog-actions>
  `,
  styles: [
    `
      mat-dialog-content {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: var(--df-gap-item);
      }
      p {
        margin: 0;
      }
      li {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--df-gap-item);
        min-height: var(--df-row);
      }
      .count {
        color: var(--df-text-2);
      }
    `,
  ],
})
export class DfStopKeyDialogComponent {
  readonly data = inject<StopKeyData>(MAT_DIALOG_DATA);
  private ref =
    inject<MatDialogRef<DfStopKeyDialogComponent, StopKeyChoice>>(MatDialogRef);
  /** Only there where the name has to be typed. */
  @ViewChild(DfTypeNameComponent) private typeName?: DfTypeNameComponent;
  readonly named = signal(false);
  note = '';
  readonly empty: ReadonlyMap<string, string> = new Map();
  readonly use = this.data.use;
  readonly lastCall = this.use?.lastAt
    ? formatRelativeTime(
        this.use.lastAt,
        Date.now(),
        inject(TranslocoService).getActiveLang() || 'en'
      )
    : null;

  stop(): void {
    if (this.typeName && !this.typeName.check()) return;
    this.ref.close({ note: this.note.trim() });
  }
}
