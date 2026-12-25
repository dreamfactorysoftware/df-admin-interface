import {
  ChangeDetectionStrategy,
  Component,
  inject,
  signal,
} from '@angular/core';
import { DatePipe, NgFor, NgIf } from '@angular/common';
import { Clipboard } from '@angular/cdk/clipboard';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfGoalStepsComponent } from './df-goal-steps.component';
import { DfSetupService } from './df-setup.service';
import { DfSetupTextService } from './setup-text.service';
import { AwayStep, Goal } from './setup.types';
import { markOf } from './goals.logic';

/** The goals and their steps, from any page. */
@Component({
  selector: 'df-setup-sheet',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    NgFor,
    NgIf,
    MatButtonModule,
    MatDialogModule,
    MatIconModule,
    TranslocoPipe,
    DfGoalStepsComponent,
  ],
  template: `
    <ng-container *ngIf="setup.goals() as s">
      <header>
        <h2 tabindex="-1">{{ 'setup.goals' | transloco }}</h2>
        <button
          mat-icon-button
          mat-dialog-close
          type="button"
          [attr.aria-label]="'close' | transloco">
          <mat-icon svgIcon="close"></mat-icon>
        </button>
      </header>
      <div class="body" data-testid="setup-list">
        <section
          *ngFor="let goal of s.goals; trackBy: trackGoal"
          [attr.data-testid]="'sheet-goal-' + goal.id"
          [attr.data-finished]="goal.finished">
          <h3>
            {{ 'setup.goal.' + goal.id | transloco }}
            <span>{{ goal.done }}/{{ goal.steps.length }}</span>
          </h3>
          <df-goal-steps
            *ngIf="!goal.finished"
            [steps]="goal.steps"
            [next]="s.next?.id"
            (followed)="ref.close()"></df-goal-steps>
        </section>
        <section *ngIf="s.away.length" data-testid="setup-away">
          <h3>{{ 'setup.away' | transloco }}</h3>
          <ul>
            <li *ngFor="let step of s.away; trackBy: trackAway">
              <span>
                {{ text.stepDone(step.id) }}
                <small>{{
                  step.until === 'never'
                    ? ('setup.awayNever' | transloco)
                    : step.until === 'everyone'
                      ? ('setup.awayEveryone' | transloco)
                      : ('setup.awayUntil'
                        | transloco: { date: step.until | date: 'MMMM d' })
                }}</small>
              </span>
              <button
                mat-button
                type="button"
                [attr.aria-label]="
                  ('setup.bringBack' | transloco) +
                  ': ' +
                  text.stepDone(step.id)
                "
                (click)="bringBack(step)">
                {{ 'setup.bringBack' | transloco }}
              </button>
            </li>
          </ul>
        </section>
      </div>
      <footer>
        <button
          mat-stroked-button
          type="button"
          data-testid="setup-copy-agent"
          (click)="copy()">
          <mat-icon [svgIcon]="copied() ? 'check' : 'content_copy'"></mat-icon>
          {{ (copied() ? 'errors.copied' : 'setup.copyForAgent') | transloco }}
        </button>
        <button mat-button type="button" (click)="hide()">
          {{ 'setup.hide' | transloco }}
        </button>
      </footer>
    </ng-container>
  `,
  styles: [
    `
      :host {
        display: flex;
        flex-direction: column;
        height: 100%;
      }
      header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 20px 16px 16px 24px;
      }
      h2 {
        margin: 0;
        font-size: var(--df-font-size-xl);
        outline: none;
      }
      .body {
        flex: 1;
        overflow-y: auto;
        border-top: 1px solid var(--df-border-2);
      }
      section {
        padding: 16px 24px;
        border-bottom: 1px solid var(--df-border-2);
      }
      h3 {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin: 0;
        font-size: var(--df-font-size-lg);
        line-height: 1.3;
      }
      h3 span {
        color: var(--df-text-2);
        font: 400 var(--df-font-size-xs) var(--df-font-mono);
        letter-spacing: normal;
      }
      df-goal-steps {
        display: block;
        margin-top: 10px;
      }
      ul {
        margin: 6px 0 0;
        padding: 0;
        list-style: none;
      }
      li {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        min-height: 44px;
      }
      small {
        display: block;
        color: var(--df-text-2);
        font-size: var(--df-font-size-xs);
      }
      footer {
        display: flex;
        justify-content: space-between;
        padding: 16px 24px;
        border-top: 1px solid var(--df-border);
      }
    `,
  ],
})
export class DfSetupSheetComponent {
  readonly setup = inject(DfSetupService);
  readonly text = inject(DfSetupTextService);
  readonly ref = inject(MatDialogRef<DfSetupSheetComponent>);
  private clipboard = inject(Clipboard);
  readonly copied = signal(false);

  trackGoal = (_: number, goal: Goal) => goal.id;
  trackAway = (_: number, step: AwayStep) => step.id;

  bringBack(step: AwayStep): void {
    const mark = markOf(step.id);
    if (step.until !== 'everyone') this.setup.putAway(step.id, null);
    else if (mark) this.setup.setDismissed(mark, false);
  }

  copy(): void {
    this.copied.set(this.clipboard.copy(this.text.forAgent()));
    setTimeout(() => this.copied.set(false), 2000);
  }

  hide(): void {
    this.setup.setHidden(true);
    this.ref.close();
  }
}
