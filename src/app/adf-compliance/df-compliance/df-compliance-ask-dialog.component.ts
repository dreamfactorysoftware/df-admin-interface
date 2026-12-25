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
import { TranslocoPipe } from '@ngneat/transloco';
import { fixLink } from '../compliance.store';

export interface AskDialogData {
  title: string;
  text: string;
  /** A page here that is part of the work, if there is one. */
  link: ReturnType<typeof fixLink>;
}

/** A setting on the server: the text for the person who can change it. */
@Component({
  selector: 'df-compliance-ask-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIf, RouterLink, MatButtonModule, MatDialogModule, TranslocoPipe],
  template: `
    <h2 mat-dialog-title>{{ data.title }}</h2>
    <div mat-dialog-content>
      <p>{{ 'compliance.ask.why' | transloco }}</p>
      <pre tabindex="0" data-testid="cp-ask-text">{{ data.text }}</pre>
      <a
        *ngIf="data.link as l"
        [routerLink]="l.path"
        [queryParams]="l.query"
        mat-dialog-close
        >{{ 'compliance.ask.link' | transloco }}</a
      >
    </div>
    <div mat-dialog-actions align="end">
      <span class="said" role="status">{{
        copied() === null
          ? ''
          : ('compliance.ask.' + (copied() ? 'copied' : 'notCopied')
            | transloco)
      }}</span>
      <button mat-button type="button" mat-dialog-close>
        {{ 'compliance.ask.close' | transloco }}
      </button>
      <button
        mat-flat-button
        color="primary"
        type="button"
        cdkFocusInitial
        (click)="copy()"
        data-testid="cp-ask-copy">
        {{ 'compliance.ask.copy' | transloco }}
      </button>
    </div>
  `,
  styles: [
    `
      @use '../../shared/components/df-dialog-surface' as *;
      @include df-dialog-surface;

      p {
        margin: 0 0 var(--df-space-3);
      }

      pre {
        border: 1px solid var(--df-border);
        border-radius: var(--df-radius-sm);
        font-family: var(--df-font);
        font-size: var(--df-font-size-sm);
        margin: 0 0 var(--df-space-3);
        max-height: 40vh;
        overflow: auto;
        padding: var(--df-space-3);
        white-space: pre-wrap;
      }

      .said {
        color: var(--df-text-2);
        margin-right: auto;
      }
    `,
  ],
})
export class DfComplianceAskDialogComponent {
  readonly data = inject<AskDialogData>(MAT_DIALOG_DATA);
  private clipboard = inject(Clipboard);
  /** Null until Copy was pressed. */
  readonly copied = signal<boolean | null>(null);

  copy(): void {
    this.copied.set(this.clipboard.copy(this.data.text));
  }
}
