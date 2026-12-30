import { AsyncPipe, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ViewChild,
  inject,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { Observable } from 'rxjs';
import { RoleAlone } from 'src/app/adf-services/delete-question/role-alone.service';
import { DfRehearsalComponent } from 'src/app/shared/rehearsal/df-rehearsal.component';
import type { RehearsalRequest } from 'src/app/shared/rehearsal/rehearsal.types';
import { formatRelativeTime } from 'src/app/shared/utilities/access-usage';
import { DfTypeNameComponent } from './df-type-name.component';
import { LastUse } from './key-state';

export interface DeleteKeyData {
  name: string;
  /** The role that nothing but this key uses. */
  role: Observable<RoleAlone | null>;
  /** Stopping it is possible, and can be taken back. */
  canStop: boolean;
  /** This console calls with it. */
  ownKey?: boolean;
  /** Absent when its calls could not be read. */
  use?: LastUse;
  /** Null where nobody would notice, or the server cannot say who. */
  change?: RehearsalRequest | null;
}

export interface DeleteKeyChoice {
  /** Stop it, delete nothing. */
  stop?: boolean;
  /** To delete as well. */
  role: RoleAlone | null;
}

/** Asks before a key is deleted, and names what nobody would need after it. */
@Component({
  selector: 'df-delete-key-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AsyncPipe,
    NgIf,
    MatButtonModule,
    MatCheckboxModule,
    MatDialogModule,
    TranslocoPipe,
    DfRehearsalComponent,
    DfTypeNameComponent,
  ],
  template: `
    <h2 mat-dialog-title>
      {{ 'confirmDeleteItem' | transloco: { name: data.name } }}
    </h2>
    <mat-dialog-content>
      <p *ngIf="data.use as use" data-testid="delete-key-use">
        <ng-container *ngIf="use.unused && !data.ownKey">{{
          'apps.stop.unused' | transloco
        }}</ng-container>
        <ng-container *ngIf="ago">{{
          (use.from ? 'apps.key.lastCallFrom' : 'apps.stop.lastCall')
            | transloco: { ago, from: use.from }
        }}</ng-container>
        <ng-container *ngIf="ago && use.calls">
          {{ 'apps.key.callsWeek' | transloco: { count: use.calls } }}
        </ng-container>
      </p>
      <p data-testid="delete-key-effect">
        {{
          (data.ownKey ? 'apps.deleteKey.ownKey' : 'deleteNote.app') | transloco
        }}
        <ng-container *ngIf="data.canStop">{{
          'apps.deleteKey.orStop' | transloco
        }}</ng-container>
      </p>
      <df-rehearsal
        *ngIf="data.change as change"
        [change]="change"></df-rehearsal>
      <mat-checkbox
        *ngIf="data.role | async as role"
        data-testid="delete-key-role"
        (change)="also = $event.checked ? role : null"
        >{{
          (role.limits.length
            ? 'apps.deleteKey.roleLimit'
            : 'apps.deleteKey.role'
          ) | transloco: { role: role.name, limits: role.limits.join(', ') }
        }}</mat-checkbox
      >
      <df-type-name
        *ngIf="data.ownKey"
        [name]="data.name"
        (fits)="named.set($event)"
        (entered)="remove()"></df-type-name>
    </mat-dialog-content>
    <mat-dialog-actions>
      <button
        mat-flat-button
        color="warn"
        type="button"
        data-testid="confirm-dialog-confirm"
        [attr.aria-disabled]="(data.ownKey && !named()) || null"
        (click)="remove()">
        {{ (also ? 'apps.deleteKey.both' : 'delete') | transloco }}
      </button>
      <button
        *ngIf="data.canStop"
        mat-stroked-button
        type="button"
        data-testid="delete-key-stop"
        [mat-dialog-close]="{ stop: true, role: null }">
        {{ 'apps.stop.action' | transloco }}
      </button>
      <button
        mat-button
        mat-dialog-close
        cdkFocusInitial
        type="button"
        data-testid="confirm-dialog-cancel">
        {{ 'keepIt' | transloco }}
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
      mat-checkbox {
        overflow-wrap: anywhere;
      }
    `,
  ],
})
export class DfDeleteKeyDialogComponent {
  readonly data = inject<DeleteKeyData>(MAT_DIALOG_DATA);
  private ref =
    inject<MatDialogRef<DfDeleteKeyDialogComponent, DeleteKeyChoice>>(
      MatDialogRef
    );
  /** Only there where the name has to be typed. */
  @ViewChild(DfTypeNameComponent) private typeName?: DfTypeNameComponent;
  readonly named = signal(false);
  also: RoleAlone | null = null;
  readonly ago = this.data.use?.lastAt
    ? formatRelativeTime(
        this.data.use.lastAt,
        Date.now(),
        inject(TranslocoService).getActiveLang() || 'en'
      )
    : '';

  remove(): void {
    if (this.typeName && !this.typeName.check()) return;
    this.ref.close({ role: this.also });
  }
}
