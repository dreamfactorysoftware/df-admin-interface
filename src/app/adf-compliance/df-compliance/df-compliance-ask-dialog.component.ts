import { Clipboard } from '@angular/cdk/clipboard';
import {
  ChangeDetectionStrategy,
  Component,
  inject,
  signal,
} from '@angular/core';
import { NgIf } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe } from '@ngneat/transloco';
import { fixLink } from '../compliance.store';

export interface AskDialogData {
  title: string;
  text: string;
  /** A page here that is part of the work, if there is one. */
  link: ReturnType<typeof fixLink>;
  /** Who was asked the last time. */
  who: string;
  /** Somebody has noted a request for this already. */
  noted: boolean;
  /** Keeps whom the text went to; null takes the note back. */
  note: (who: string | null) => void;
}

/** A setting on the server: the text for the person who can change it. */
@Component({
  selector: 'df-compliance-ask-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgIf,
    RouterLink,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    TranslocoPipe,
  ],
  template: `
    <h2 mat-dialog-title>{{ data.title }}</h2>
    <div mat-dialog-content>
      <p>{{ 'compliance.ask.why' | transloco }}</p>
      <mat-form-field
        class="who"
        appearance="outline"
        subscriptSizing="dynamic">
        <mat-label>{{ 'compliance.ask.who' | transloco }}</mat-label>
        <input
          matInput
          #who
          [value]="data.who"
          maxlength="120"
          autocomplete="off"
          (keydown.enter)="copy(who.value)"
          data-testid="cp-ask-who" />
      </mat-form-field>
      <pre tabindex="0" data-testid="cp-ask-text">{{ data.text }}</pre>
      <a
        *ngIf="data.link as l"
        class="df-link"
        [routerLink]="l.path"
        [queryParams]="l.query"
        mat-dialog-close
        >{{ 'compliance.ask.link' | transloco }}</a
      >
    </div>
    <div mat-dialog-actions>
      <button
        mat-flat-button
        color="primary"
        type="button"
        (click)="copy(who.value)"
        data-testid="cp-ask-copy">
        {{ 'compliance.ask.copy' | transloco }}
      </button>
      <button
        *ngIf="data.noted"
        mat-button
        type="button"
        mat-dialog-close
        (click)="data.note(null)"
        data-testid="cp-ask-forget">
        {{ 'compliance.ask.forget' | transloco }}
      </button>
      <button mat-button type="button" mat-dialog-close>
        {{ 'compliance.ask.close' | transloco }}
      </button>
      <span class="said" role="status">{{
        copied() === null
          ? ''
          : ('compliance.ask.' + (copied() ? 'copied' : 'notCopied')
            | transloco)
      }}</span>
    </div>
  `,
  styles: [
    `
      @use '../../shared/components/df-dialog-surface' as *;
      @include df-dialog-surface;

      p {
        margin: 0 0 var(--df-gap-item);
      }

      pre {
        background: var(--df-hover);
        font: var(--df-type-body);
        margin: var(--df-gap-item) 0;
        max-height: var(--df-scroll);
        overflow: auto;
        padding: var(--df-inset);
        overflow-wrap: anywhere;
        white-space: pre-wrap;
      }

      .said {
        color: var(--df-text-2);
      }
    `,
  ],
})
export class DfComplianceAskDialogComponent {
  readonly data = inject<AskDialogData>(MAT_DIALOG_DATA);
  private clipboard = inject(Clipboard);
  /** Null until Copy was pressed. */
  readonly copied = signal<boolean | null>(null);

  copy(who: string): void {
    const done = this.clipboard.copy(this.data.text);
    this.copied.set(done);
    if (done) this.data.note(who);
  }
}
