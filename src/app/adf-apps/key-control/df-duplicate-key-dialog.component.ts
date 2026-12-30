import { NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import {
  AbstractControl,
  FormControl,
  FormsModule,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatRadioModule } from '@angular/material/radio';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfAccessWordsComponent } from 'src/app/shared/components/df-scope-map/df-access-words.component';

export interface DuplicateKeyData {
  name: string;
  /** Names that are taken. */
  names: string[];
  active: boolean;
  /** Null for a key without a role. */
  role: string | null;
  roleId?: number | null;
  /** What a copy of the role would have to say; null when there can be none. */
  ownRole: {
    privateLookups: string[];
    realValues: boolean;
    /** Real values of personal data go to a copy, too. */
    exposes?: boolean;
    /** The most that the role allows; null for reading alone. */
    weight?: 'delete' | 'write' | null;
  } | null;
}

export interface DuplicateKeyChoice {
  name: string;
  ownRole: boolean;
  /** Less than the first key may do; only with a role of its own. */
  readOnly?: boolean;
  masked?: boolean;
}

/** Asks for the name of a second key, and whether it shares the role. */
@Component({
  selector: 'df-duplicate-key-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgIf,
    FormsModule,
    ReactiveFormsModule,
    MatButtonModule,
    MatCheckboxModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatRadioModule,
    TranslocoPipe,
    DfAccessWordsComponent,
  ],
  template: `
    <h2 mat-dialog-title>
      {{ 'duplicateOf' | transloco: { name: data.name } }}
    </h2>
    <form (ngSubmit)="done()">
      <mat-dialog-content>
        <p *ngIf="!data.active">
          {{ 'apps.duplicate.stopped' | transloco: { name: data.name } }}
        </p>
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-label>{{ 'apps.duplicate.nameLabel' | transloco }}</mat-label>
          <input
            matInput
            class="df-name"
            autocomplete="off"
            cdkFocusInitial
            data-testid="duplicate-name"
            [formControl]="name" />
          <mat-error>{{
            (name.hasError('taken')
              ? 'validation.nameExists'
              : 'validation.required'
            ) | transloco
          }}</mat-error>
        </mat-form-field>
        <df-access-words
          *ngIf="data.roleId as id"
          [roleId]="id"
          [name]="name.value || data.name"></df-access-words>
        <p
          *ngIf="heavy() as what"
          class="weight"
          data-testid="duplicate-weight">
          {{ 'apps.duplicate.weight.' + what | transloco
          }}<i class="df-square un" aria-hidden="true"></i>
        </p>
        <mat-radio-group
          *ngIf="data.role && data.ownRole as own; else shared"
          [attr.aria-label]="'role' | transloco"
          [value]="ownRole()"
          (change)="ownRole.set($event.value)">
          <mat-radio-button [value]="false" data-testid="duplicate-same-role">
            {{ 'apps.duplicate.sameRole' | transloco: { role: data.role } }}
            <small>{{ 'apps.duplicate.sameRoleNote' | transloco }}</small>
          </mat-radio-button>
          <mat-radio-button [value]="true" data-testid="duplicate-own-role">
            {{ 'apps.duplicate.ownRole' | transloco }}
            <small>{{ 'apps.duplicate.ownRoleNote' | transloco }}</small>
            <small *ngIf="own.realValues">{{
              'apps.duplicate.masked' | transloco
            }}</small>
            <small *ngIf="own.privateLookups.length">{{
              'apps.duplicate.lookups'
                | transloco: { names: own.privateLookups.join(', ') }
            }}</small>
          </mat-radio-button>
        </mat-radio-group>
        <div *ngIf="ownRole() && data.ownRole as own" class="less">
          <mat-checkbox
            *ngIf="own.weight"
            data-testid="duplicate-read-only"
            [checked]="readOnly()"
            (change)="readOnly.set($event.checked)"
            >{{ 'apps.duplicate.readOnly' | transloco }}</mat-checkbox
          >
          <mat-checkbox
            *ngIf="own.exposes"
            data-testid="duplicate-mask"
            [checked]="masked()"
            (change)="masked.set($event.checked)"
            >{{ 'apps.duplicate.mask' | transloco }}</mat-checkbox
          >
        </div>
        <ng-template #shared>
          <p *ngIf="data.role">
            {{ 'apps.duplicate.sameRole' | transloco: { role: data.role } }}.
            {{ 'apps.duplicate.sameRoleNote' | transloco }}
          </p>
        </ng-template>
      </mat-dialog-content>
      <mat-dialog-actions>
        <button mat-flat-button color="primary" class="save-btn" type="submit">
          {{ 'duplicate' | transloco }}
        </button>
        <button mat-button mat-dialog-close type="button">
          {{ 'cancel' | transloco }}
        </button>
      </mat-dialog-actions>
    </form>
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
      .less {
        display: grid;
        /* design: below the words of the choice, past its circle */
        padding-left: 28px;
      }
      mat-radio-group {
        display: grid;
        gap: var(--df-gap-control);
      }
      small {
        display: block;
        font: var(--df-type-note);
        color: var(--df-text-2);
      }
    `,
  ],
})
export class DfDuplicateKeyDialogComponent {
  readonly data = inject<DuplicateKeyData>(MAT_DIALOG_DATA);
  private ref =
    inject<MatDialogRef<DfDuplicateKeyDialogComponent, DuplicateKeyChoice>>(
      MatDialogRef
    );
  readonly ownRole = signal(false);
  readonly readOnly = signal(false);
  readonly masked = signal(false);
  /** What a second key of this kind can do harm with, as chosen. */
  readonly heavy = computed(() => {
    const { weight, exposes } = this.data.ownRole ?? {};
    const own = this.ownRole();
    const deletes = weight === 'delete' && !(own && this.readOnly());
    const real = !!exposes && !(own && this.masked());
    return deletes && real ? 'both' : deletes ? 'delete' : real ? 'real' : null;
  });
  readonly name = new FormControl('', {
    nonNullable: true,
    validators: [
      Validators.required,
      ({ value }: AbstractControl) =>
        this.data.names.includes(value) ? { taken: true } : null,
    ],
  });

  done(): void {
    this.name.markAsTouched();
    if (this.name.invalid) return;
    const ownRole = this.ownRole();
    this.ref.close({
      name: this.name.value,
      ownRole,
      ...(ownRole && this.readOnly() && { readOnly: true }),
      ...(ownRole && this.masked() && { masked: true }),
    });
  }
}
