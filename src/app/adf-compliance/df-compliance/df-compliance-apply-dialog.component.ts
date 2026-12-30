import { Component, Inject, OnDestroy, inject } from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { Observable, Subscription, of } from 'rxjs';
import { BaselineChange, BaselineRule } from '../compliance.types';

/** Columns spelled out per rule. */
const MATCHES_NAMED = 5;

/** `newKeys`: that question first, then this one again. */
export type ApplyAnswer = boolean | 'newKeys';

export interface ApplyDialogData {
  name: string;
  /** Exactly the server's `changes`, in its order. */
  changes: BaselineChange[];
  /** Those that change nothing for anybody before new keys get masked values,
   *  by id. */
  later?: string[];
  /** The rest of them: rules that match no column now. */
  idle?: BaselineChange[];
  /** What the rules match now; missing where the server cannot tell. */
  rules$?: Observable<BaselineRule[]>;
}

/**
 * Apply confirm: the list of what will change is the message, exactly as
 * the server reports it. Closes with true on Apply.
 */
@Component({
  selector: 'df-compliance-apply-dialog',
  standalone: true,
  imports: [NgIf, NgFor, MatButtonModule, MatDialogModule, TranslocoPipe],
  template: `
    <h2 mat-dialog-title>
      {{ 'compliance.applyDialog.title' | transloco: { name: data.name } }}
    </h2>
    <div mat-dialog-content class="body">
      <ul class="df-list" *ngIf="now.length" data-testid="cp-apply-changes">
        <li *ngFor="let c of now; trackBy: trackChange">
          {{ c.text }}
        </li>
      </ul>
      <ng-container *ngIf="rules.length">
        <p>{{ 'compliance.applyDialog.newRules' | transloco }}</p>
        <ul class="df-list" data-testid="cp-apply-new-rules">
          <li *ngFor="let c of rules; trackBy: trackChange">
            {{ c.text }}
            <span
              class="matches"
              *ngIf="matches[c.id] as words"
              data-testid="cp-apply-matches">
              {{ words }}
            </span>
          </li>
        </ul>
      </ng-container>
      <ng-container *ngIf="later.length">
        <p data-testid="cp-apply-later">
          {{ 'compliance.applyDialog.later' | transloco }}
        </p>
        <ul class="df-list">
          <li *ngFor="let c of later; trackBy: trackChange">{{ c.text }}</li>
        </ul>
      </ng-container>
      <ng-container *ngIf="data.idle?.length">
        <p>{{ 'compliance.applyDialog.idle' | transloco }}</p>
        <ul class="df-list" data-testid="cp-apply-idle">
          <li *ngFor="let c of data.idle; trackBy: trackChange">
            {{ c.text }}
            <span class="matches" *ngIf="why[c.id] as words">{{ words }}</span>
          </li>
        </ul>
      </ng-container>
      <p *ngIf="rulesUnseen" data-testid="cp-apply-rules">
        {{ 'compliance.applyDialog.rules' | transloco }}
      </p>
      <p
        *ngIf="!data.changes.length && !data.idle?.length"
        data-testid="cp-apply-none">
        {{ 'compliance.applyDialog.none' | transloco }}
      </p>
    </div>
    <div mat-dialog-actions>
      <button
        *ngIf="data.later?.length"
        mat-flat-button
        color="primary"
        type="button"
        cdkFocusInitial
        mat-dialog-close="newKeys"
        data-testid="cp-apply-new-keys">
        {{ 'compliance.applyDialog.newKeys' | transloco }}
      </button>
      <button
        *ngIf="data.later?.length; else apply"
        mat-button
        type="button"
        [mat-dialog-close]="true"
        data-testid="cp-apply-confirm">
        {{ 'compliance.applyDialog.anyway' | transloco }}
      </button>
      <button
        mat-button
        type="button"
        [mat-dialog-close]="undefined"
        data-testid="cp-apply-cancel">
        {{ 'compliance.cancel' | transloco }}
      </button>
      <ng-template #apply>
        <button
          mat-flat-button
          color="primary"
          type="button"
          cdkFocusInitial
          [mat-dialog-close]="true"
          data-testid="cp-apply-confirm">
          {{ 'compliance.applyDialog.confirm' | transloco }}
        </button>
      </ng-template>
    </div>
  `,
  styles: [
    `
      @use '../../shared/components/df-dialog-surface' as *;
      @include df-dialog-surface;

      p {
        margin: 0 0 var(--df-gap-control);
      }

      ul + p {
        margin-top: var(--df-gap-block);
      }

      li {
        padding-block: var(--df-gap-control);
      }

      .matches {
        color: var(--df-text-2);
        display: block;
        font: var(--df-type-note);
        overflow-wrap: anywhere;
      }
    `,
  ],
})
export class DfComplianceApplyDialogComponent implements OnDestroy {
  private sub = new Subscription();
  readonly later = this.data.changes.filter(c =>
    this.data.later?.includes(c.id)
  );
  /** They find columns; the others are settings. */
  readonly rules = this.data.changes.filter(c => c.id.startsWith('rule:'));
  readonly now = this.data.changes.filter(
    c => !this.later.includes(c) && !this.rules.includes(c)
  );
  /** Per change, the columns its rule matches. */
  readonly matches: Record<string, string> = {};
  /** Per rule that matches nothing, the reason. */
  readonly why: Record<string, string> = {};
  private rulesRead = false;

  private readonly transloco = inject(TranslocoService);

  constructor(@Inject(MAT_DIALOG_DATA) public data: ApplyDialogData) {
    this.sub.add(
      (data.rules$ ?? of([])).subscribe({
        next: rules => this.readRules(rules),
        error: () => this.readRules([]),
      })
    );
  }

  /** New rules whose columns only a scan can name. */
  get rulesUnseen(): boolean {
    return (
      this.rulesRead &&
      this.data.changes.some(
        c => c.id.startsWith('rule:') && !this.matches[c.id]
      )
    );
  }

  private readRules(rules: BaselineRule[]): void {
    this.rulesRead = true;
    rules.forEach(({ matches, columns, why }, i) => {
      if (matches === null) return;
      const names = columns.slice(0, MATCHES_NAMED).map(c => c.id);
      const more = matches - names.length;
      this.matches[`rule:${i}`] = names.length
        ? this.transloco.translate('compliance.applyDialog.matches', {
            names: names.join(', ') + (more > 0 ? ` +${more}` : ''),
          })
        : this.noMatch(why);
      // That no column has such a name is said above them.
      this.why[`rule:${i}`] =
        why?.code === 'no_such_name' ? '' : this.reason(why);
    });
  }

  /** Why nothing carries this rule, where the server knows. */
  private noMatch(why: BaselineRule['why']): string {
    return [
      this.transloco.translate('compliance.applyDialog.noMatch'),
      this.reason(why),
    ]
      .filter(Boolean)
      .join(' ');
  }

  private reason(why: BaselineRule['why']): string {
    const t = (key: string, params?: Record<string, unknown>) =>
      this.transloco.translate(`compliance.applyDialog.${key}`, params);
    const said =
      why &&
      {
        key_column: () => t('why.key', { names: why.columns.join(', ') }),
        not_scanned: () =>
          t('why.notScanned', { names: why.databases.join(', ') }),
        no_such_name: () => t('why.noName'),
      }[why.code];
    return said?.() ?? '';
  }

  ngOnDestroy(): void {
    this.sub.unsubscribe();
  }

  trackChange = (_: number, c: BaselineChange) => c.id;
}
