import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  Output,
  inject,
} from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfSetupService } from './df-setup.service';
import { DfSetupTextService } from './setup-text.service';
import { GoalStep, StepId } from './setup.types';

const DAY_MS = 86_400_000;

/** The steps of one goal: what is done, and a link for each open one. */
@Component({
  selector: 'df-goal-steps',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgFor,
    NgIf,
    RouterLink,
    MatIconModule,
    MatMenuModule,
    TranslocoPipe,
  ],
  template: `
    <ul>
      <li
        *ngFor="let step of steps; trackBy: trackStep"
        [attr.data-testid]="'step-' + step.id"
        [attr.data-state]="step.done ? 'done' : 'open'"
        [class.next]="step.id === next">
        <span class="box" aria-hidden="true"></span>
        <span class="name" *ngIf="step.done; else open">
          {{ text.stepDone(step.id) }}
          <span class="cdk-visually-hidden">{{
            'setup.state.ok' | transloco
          }}</span>
        </span>
        <ng-template #open>
          <a
            class="name"
            [attr.data-testid]="step.id === next ? 'next-step' : null"
            [routerLink]="step.link.path"
            [queryParams]="step.link.query"
            (click)="followed.emit()"
            >{{ text.step(step)
            }}<mat-icon *ngIf="step.id === next" svgIcon="arrow_forward">
            </mat-icon
          ></a>
          <button
            type="button"
            class="later"
            [matMenuTriggerFor]="menu"
            [attr.data-testid]="'later-' + step.id"
            [title]="'setup.later' | transloco"
            [attr.aria-label]="
              'setup.laterFor' | transloco: { step: text.step(step) }
            ">
            <mat-icon svgIcon="schedule"></mat-icon>
          </button>
          <mat-menu #menu="matMenu" xPosition="before">
            <button mat-menu-item (click)="later(step.id, 7)">
              {{ 'setup.laterWeek' | transloco }}
            </button>
            <button mat-menu-item (click)="later(step.id, 30)">
              {{ 'setup.laterMonth' | transloco }}
            </button>
            <button mat-menu-item (click)="later(step.id, 'never')">
              {{ 'setup.laterNever' | transloco }}
            </button>
          </mat-menu>
        </ng-template>
      </li>
    </ul>
  `,
  styles: [
    `
      ul {
        display: grid;
        gap: 2px;
        margin: 0;
        padding: 0;
        list-style: none;
      }
      li {
        display: flex;
        align-items: center;
        gap: 10px;
        min-height: 32px;
      }
      .box {
        flex: none;
        width: 11px;
        height: 11px;
        border: 1px solid var(--df-border-strong);
      }
      [data-state='done'] .box {
        border-color: var(--df-led-on);
        background: var(--df-led-on);
      }
      .name {
        flex: 1;
        min-width: 0;
        padding: 5px 0;
        line-height: 1.35;
      }
      [data-state='done'] .name {
        color: var(--df-text-2);
      }
      /* The one step that helps most is the only solid block on the page. */
      .next .name {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 8px 10px;
        border-radius: var(--df-radius-sm);
        background: var(--df-accent);
        color: var(--df-accent-contrast);
        text-decoration: none;
      }
      .next .name:hover {
        background: var(--df-accent-hover);
      }
      .mat-icon {
        flex: none;
        width: 16px;
        height: 16px;
      }
      .later {
        flex: none;
        margin-right: -6px;
        padding: 6px;
        border: 0;
        border-radius: var(--df-radius-sm);
        background: none;
        color: var(--df-text-2);
        line-height: 0;
        cursor: pointer;
      }
      .later:hover {
        background: var(--df-hover);
        color: var(--df-text);
      }
      @media (pointer: coarse), (max-width: 720px) {
        li {
          min-height: 44px;
        }
        .name {
          padding: 13px 0;
        }
        .next .name {
          padding: 13px 12px;
        }
        .later {
          margin-right: -14px;
          padding: 14px;
        }
      }
    `,
  ],
})
export class DfGoalStepsComponent {
  @Input({ required: true }) steps: GoalStep[] = [];
  /** The step to put first in the eye, if it is one of these. */
  @Input() next?: StepId;
  /** A step was opened. */
  @Output() followed = new EventEmitter<void>();
  /** A step was put away, and its row is gone. */
  @Output() putAway = new EventEmitter<void>();

  readonly text = inject(DfSetupTextService);
  private setup = inject(DfSetupService);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);

  trackStep = (_: number, step: GoalStep) => step.id;

  later(id: StepId, days: number | 'never'): void {
    this.setup.putAway(
      id,
      days === 'never' ? days : Date.now() + days * DAY_MS
    );
    this.putAway.emit();
    // The button that had the focus went with the row.
    setTimeout(() =>
      this.host.nativeElement.querySelector<HTMLElement>('a, button')?.focus()
    );
  }
}
