import { NgFor, NgIf } from '@angular/common';
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatRadioModule } from '@angular/material/radio';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { DfRehearsalComponent } from 'src/app/shared/rehearsal/df-rehearsal.component';
import type { RehearsalRequest } from 'src/app/shared/rehearsal/rehearsal.types';
import { formatRelativeTime } from 'src/app/shared/utilities/access-usage';
import { LastUse } from './key-state';

export interface ReplaceKeyData {
  name: string;
  active: boolean;
  /** The server can keep the old key going for a while. */
  overlap: boolean;
  /** Somebody has it who should not. */
  leaked?: boolean;
  /** Absent when its calls could not be read. */
  use?: LastUse;
  /** Null on a server that cannot say what ending the old key does. */
  change?: RehearsalRequest | null;
}

export interface ReplaceKeyChoice {
  /** The old key goes on for so long; 0 ends it at once. */
  hours: number;
}

const DAY_MS = 86_400_000;

/** Asks before a key is replaced, with who still calls with it. */
@Component({
  selector: 'df-replace-key-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgFor,
    NgIf,
    MatButtonModule,
    MatDialogModule,
    MatRadioModule,
    TranslocoPipe,
    DfRehearsalComponent,
  ],
  template: `
    <h2 mat-dialog-title>
      {{ 'apps.key.replaceTitle' | transloco: { name: data.name } }}
    </h2>
    <form (submit)="replace($event)">
      <mat-dialog-content>
        <p *ngIf="data.use as use" data-testid="replace-key-use">
          <ng-container *ngIf="use.unused">{{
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
        <mat-radio-group
          *ngIf="data.overlap"
          class="why"
          [attr.aria-label]="'apps.key.why.label' | transloco"
          [value]="why()"
          (change)="why.set($event.value)">
          <mat-radio-button value="leaked" data-testid="replace-key-leaked">{{
            'apps.key.why.leaked' | transloco
          }}</mat-radio-button>
          <mat-radio-button value="planned" data-testid="replace-key-planned">{{
            'apps.key.why.planned' | transloco
          }}</mat-radio-button>
        </mat-radio-group>
        <mat-radio-group
          *ngIf="data.overlap && why() === 'planned'"
          class="hours"
          [attr.aria-label]="'apps.key.oldKey' | transloco"
          [value]="planned()"
          (change)="planned.set($event.value)">
          <mat-radio-button
            *ngFor="let choice of choices"
            [value]="choice"
            [attr.data-testid]="'replace-key-hours-' + choice"
            >{{ 'apps.key.oldHours.' + choice | transloco }}</mat-radio-button
          >
        </mat-radio-group>
        <p
          *ngIf="why() && !(endsNow() && data.change); else ask"
          data-testid="replace-key-effect"
          role="status">
          {{ effect() | transloco }}
        </p>
        <df-rehearsal
          *ngIf="endsNow() && data.change as change"
          [change]="change"></df-rehearsal>
        <ng-template #ask>
          <p
            *ngIf="asked()"
            class="wrong"
            role="alert"
            data-testid="replace-key-ask">
            {{ 'apps.key.why.choose' | transloco }}
          </p>
        </ng-template>
      </mat-dialog-content>
      <mat-dialog-actions>
        <button
          mat-flat-button
          color="warn"
          type="submit"
          data-testid="replace-key-confirm">
          {{ 'apps.key.replace' | transloco }}
        </button>
        <button
          mat-button
          mat-dialog-close
          type="button"
          [attr.cdkFocusInitial]="data.overlap ? null : ''">
          {{ 'cancel' | transloco }}
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styles: [
    `
      mat-dialog-content {
        display: grid;
        gap: var(--df-gap-item);
      }
      p {
        margin: 0;
        overflow-wrap: anywhere;
      }
      mat-radio-group {
        display: grid;
        gap: var(--df-gap-control);
      }
      .hours {
        grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
        /* design: below the words of the choice, past its circle */
        padding-left: 28px;
      }
      .wrong {
        color: var(--df-danger);
      }
    `,
  ],
})
export class DfReplaceKeyDialogComponent implements AfterViewInit {
  readonly data = inject<ReplaceKeyData>(MAT_DIALOG_DATA);
  private ref =
    inject<MatDialogRef<DfReplaceKeyDialogComponent, ReplaceKeyChoice>>(
      MatDialogRef
    );
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly choices = [1, 24, 168];
  /** No call in 7 days, as far as anybody can tell. */
  private readonly quiet =
    !!this.data.use && (this.data.use.unused || this.data.use.calls === '0');
  private readonly calledLately =
    this.data.active &&
    !!this.data.use?.lastAt &&
    Date.now() - this.data.use.lastAt.getTime() < DAY_MS;
  /** Ending a key that something calls with is for a person to say. One that
   *  is stopped or quiet can end at once. */
  readonly why = signal<'leaked' | 'planned' | null>(
    !this.data.overlap ||
      !this.data.active ||
      ((this.data.leaked || this.quiet) && !this.calledLately)
      ? 'leaked'
      : null
  );
  readonly planned = signal(24);
  readonly hours = computed(() =>
    this.data.overlap && this.why() === 'planned' ? this.planned() : 0
  );
  readonly endsNow = computed(() => this.why() === 'leaked');
  readonly asked = signal(false);
  readonly ago = this.data.use?.lastAt
    ? formatRelativeTime(
        this.data.use.lastAt,
        Date.now(),
        inject(TranslocoService).getActiveLang() || 'en'
      )
    : '';

  /** A stopped key is as good as over; the new one is what it is replaced
   *  for, so that works at once. */
  readonly effect = computed(() =>
    this.hours()
      ? 'apps.key.replaceOverlap'
      : this.data.active
        ? 'apps.key.replaceMessage'
        : 'apps.key.replaceStarts'
  );

  /** The question that is open, else the way out: a second Enter must not
   *  end a key. */
  ngAfterViewInit(): void {
    setTimeout(() => this.focusNext());
  }

  private focusNext(): void {
    this.host.nativeElement
      .querySelector<HTMLElement>(
        this.why() ? '[mat-dialog-close]' : '.why input'
      )
      ?.focus();
  }

  replace(event: Event): void {
    event.preventDefault();
    if (this.why()) {
      this.ref.close({ hours: this.hours() });
      return;
    }
    this.asked.set(true);
    this.focusNext();
  }
}
